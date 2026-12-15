const { enemies, parties, playerToParty, players } = require("../state");
const { findSocketByPlayerId } = require("../utils/socketUtils");
const { validateEnemyHit, sanitizeStatusDuration, applyControlStatus } = require("../utils/combatValidation");
const { isBossType } = require("../data/enemyStats");

// ドロップ抽選（当たったアイテムIDの配列を返す）
function rollDrops(enemy) {
    return (enemy.drops || [])
        .filter(drop => Math.random() < drop.chance)
        .map(drop => drop.id);
}

module.exports = function registerEnemyHandlers(socket, { io, aiManager, enemyService, abyssService }) {
    const playerId = socket.data.playerId;

    // 撃破通知を送る。パーティーがある場合は同じマップのメンバーで経験値・ゴールドを等分する
    function notifyDefeat(mapKey, enemy, drops) {
        const payload = (exp, gold, dropList) => ({
            id: enemy.id,
            type: enemy.type,
            level: enemy.level,
            x: enemy.x,
            y: enemy.y,
            killedBy: playerId,
            exp,
            gold,
            drops: dropList
        });

        const partyId = playerToParty[playerId];
        if (!(partyId && parties[partyId])) {
            io.to(`map:${mapKey}`).emit("enemyDefeated", payload(enemy.exp, enemy.gold, drops));
            return;
        }

        const membersInMap = parties[partyId].members.filter(id => players[id]?.map === mapKey);
        const shareCount = membersInMap.length;

        membersInMap.forEach(memberId => {
            const memberSocket = findSocketByPlayerId(io, memberId);
            if (!memberSocket) return;

            memberSocket.emit("enemyDefeated", payload(
                Math.ceil(enemy.exp / shareCount),
                Math.ceil(enemy.gold / shareCount),
                memberId === playerId ? drops : [] // ドロップはキラーのみ
            ));
        });
    }

    socket.on("enemyHit", (data = {}) => {
        const mapKey = socket.data.map;
        const { id, damage } = data;
        const enemy = enemies[mapKey]?.[id];
        if (!enemy) return;

        const validation = validateEnemyHit({ player: players[playerId], mapKey, enemy, damage });
        if (!validation.ok) {
            socket.emit("enemyStatUpdate", { id, hp: enemy.hp, maxHp: enemy.maxHp });
            return;
        }

        enemy.hp -= validation.damage;

        // クライアントから届く状態異常時間は上限を設け、ボスは成功ごとに耐性時間を得る。
        const freezeMs = sanitizeStatusDuration(data.freezeMs);
        const paralyzeMs = sanitizeStatusDuration(data.paralyzeMs);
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
