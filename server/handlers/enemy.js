const { enemies, parties, playerToParty, players } = require("../state");
const { findSocketByPlayerId } = require("../utils/socketUtils");
const { validateEnemyHit, sanitizeStatusDuration, applyControlStatus } = require("../utils/combatValidation");
const { validateCombatHit, rollAuthorizedControl } = require("../utils/combatAuthority");
const { isBossType } = require("../data/enemyStats");

// ドロップ抽選（当たったアイテムIDの配列を返す）
function rollDrops(enemy) {
    return (enemy.drops || [])
        .filter(drop => Math.random() < drop.chance)
        .map(drop => drop.id);
}

module.exports = function registerEnemyHandlers(socket, { io, aiManager, enemyService, abyssService }) {
    const playerId = socket.data.playerId;

    // 撃破通知はマップ全員へ届けるが、報酬はダメージ参加者とそのパーティーだけに渡す。
    function notifyDefeat(mapKey, enemy, drops) {
        const payload = (exp, gold, dropList, rewardEligible) => ({
            id: enemy.id,
            type: enemy.type,
            level: enemy.level,
            x: enemy.x,
            y: enemy.y,
            killedBy: playerId,
            exp,
            gold,
            drops: dropList,
            rewardEligible,
        });

        const partyId = playerToParty[playerId];
        const contributors = Object.keys(enemy.damageByPlayer || {})
            .filter(id => players[id]?.map === mapKey);
        const partyMembers = partyId && parties[partyId]
            ? parties[partyId].members.filter(id => players[id]?.map === mapKey)
            : [];
        const partyParticipated = partyMembers.some(id => contributors.includes(id));
        const rewardMembers = partyParticipated ? partyMembers : contributors;
        const shareCount = Math.max(1, rewardMembers.length);
        const eligible = new Set(rewardMembers);

        // Battle-state sync is separate from rewards: everyone removes the dead enemy,
        // while only eligible players receive XP, gold, drops, and quest progress.
        Object.entries(players).forEach(([id, player]) => {
            if (player?.map !== mapKey) return;
            const target = findSocketByPlayerId(io, id);
            if (!target) return;
            target.emit("enemyDefeated", eligible.has(id)
                ? payload(
                    Math.ceil(enemy.exp / shareCount),
                    Math.ceil(enemy.gold / shareCount),
                    id === playerId ? drops : [], // レアドロップは撃破者に付与
                    true
                )
                : payload(0, 0, [], false));
        });
    }

    socket.on("enemyHit", (data = {}) => {
        const mapKey = socket.data.map;
        const { id, damage } = data;
        const enemy = enemies[mapKey]?.[id];
        if (!enemy) return;

        const player = players[playerId];
        const hasCombatMeta = typeof data.skillId === "string" && typeof data.actionId === "string";
        const authoritative = hasCombatMeta ? validateCombatHit({
            player, enemy, skillId: data.skillId, actionId: data.actionId, damage,
        }) : null;
        const legacyActionId = `legacy-${playerId}-${Math.floor(Date.now() / 500)}`;
        const legacyAuthoritative = !hasCombatMeta && player?.combatProfile
            ? validateCombatHit({ player, enemy, skillId: "basic_attack", actionId: legacyActionId, damage })
            : null;
        const selected = hasCombatMeta ? authoritative : (legacyAuthoritative || validateEnemyHit({ player, mapKey, enemy, damage }));
        const validation = { ...selected, ok: !!selected?.ok && player?.map === mapKey && player?.hp > 0 };
        if (!validation.ok) {
            if (Number.isFinite(player?.serverMp)) socket.emit("combatResourceUpdate", { mp: player.serverMp, reason: validation.reason });
            socket.emit("enemyStatUpdate", { id, hp: enemy.hp, maxHp: enemy.maxHp });
            return;
        }
        socket.data.serverMp = player.serverMp;
        socket.data.serverMpUpdatedAt = player.serverMpUpdatedAt;
        if (Number.isFinite(validation.mp)) socket.emit("combatResourceUpdate", { mp: validation.mp });

        enemy.hp -= validation.damage;
        if (!enemy.damageByPlayer) enemy.damageByPlayer = Object.create(null);
        enemy.damageByPlayer[playerId] = (enemy.damageByPlayer[playerId] || 0) + validation.damage;

        // クライアントから届く状態異常時間は上限を設け、ボスは成功ごとに耐性時間を得る。
        const authorizedStatus = hasCombatMeta ? rollAuthorizedControl(player.combatProfile || {}, validation.skill, data) : null;
        const freezeMs = hasCombatMeta ? (authorizedStatus?.type === "freeze" ? authorizedStatus.duration : 0) : sanitizeStatusDuration(data.freezeMs);
        const paralyzeMs = hasCombatMeta ? (authorizedStatus?.type === "paralyze" ? authorizedStatus.duration : 0) : sanitizeStatusDuration(data.paralyzeMs);
        const requestedType = freezeMs > 0 ? "freeze" : (paralyzeMs > 0 ? "paralyze" : null);
        if (requestedType) {
            const status = applyControlStatus(enemy, requestedType, freezeMs || paralyzeMs, {
                boss: isBossType(enemy.type),
            });
            io.to(`map:${mapKey}`).emit("enemyStatusChanged", {
                id: enemy.id,
                type: status.type,
                applied: status.applied,
                resisted: status.resisted,
                endTime: status.endTime,
                resistUntil: status.resistUntil,
            });
        }

        if (enemy.hp <= 0) {
            // AI に死亡を通知（学習反映）
            aiManager.unregisterEnemy(id);
            delete enemies[mapKey][id];

            notifyDefeat(mapKey, enemy, rollDrops(enemy));

            // 無限の深淵: 階層の敵を倒しきったらクリア報酬を配る
            abyssService.onEnemyDefeated(mapKey);

            // クエスト用ボスなど noAutoRespawn な敵は、倒された後に自動では復活しない。
            // 再度挑戦したい場合は requestBossSpawn で明示的にスポーンし直す。
            if (!enemy.noAutoRespawn) {
                setTimeout(() => enemyService.respawnEnemy(mapKey, enemy), enemy.respawnDelay);
            }
        } else {
            io.to(`map:${mapKey}`).emit("enemyStatUpdate", {
                id,
                hp: enemy.hp,
                maxHp: enemy.maxHp
            });
        }
    });

    // クエスト用ボス（boss_spawnレイヤーのもの）をこのプレイヤーのいるマップに出現させる。
    // 既に同じスポーン地点のボスが生きていれば何もしない（enemyService側で二重湧き防止）。
    // これにより、同じマップにいる全員に同じボスが見え、パーティー共有の撃破通知・
    // 経験値分配もそのまま適用される（notifyDefeat参照）。
    socket.on("requestBossSpawn", () => {
        const mapKey = socket.data.map;
        if (!mapKey) return;
        enemyService.spawnBossOnDemand(mapKey);
    });
};
