const {
    KNOWN_MAPS,
    AI_UPDATE_INTERVAL,
    AI_STATS_LOG_INTERVAL,
    ENEMY_LEASH_RADIUS,
    ENEMY_HOME_SPEED,
    ENEMY_ATTACK_RANGE,
    ENEMY_WANDER_JITTER,
    ENEMY_ATTACK_COOLDOWN_MS
} = require("../config");
const { players, enemies } = require("../state");
const { findSocketByPlayerId } = require("../utils/socketUtils");
const { getLevelDiffMultiplier } = require("../utils/levelScaling");
const { getEnemyStats, isBossType } = require("../data/enemyStats");
const { selectBossPhase, isInsideBossAttack } = require("../utils/bossCombat");

// dx/dy は px/秒 なので、経過時間(秒)を掛けて1tickあたりの移動量に変換する
// 例: approach 50px/s * 0.15s = 7.5px/tick
const MOVE_SCALE = AI_UPDATE_INTERVAL / 1000;

function isTooFarFromSpawn(enemy, hasTarget = false) {
    if (enemy.noLeash) return false; // 無限の深淵の敵は、広場のどこまでも追ってくる
    let limit = hasTarget ? ENEMY_LEASH_RADIUS * 1.2 : ENEMY_LEASH_RADIUS;
    // 挑発中は、タンクが少し離れた場所に立っていても追い続けられるよう帰還距離を広げる
    // （でないと挑発した直後に元の場所へ瞬間移動で戻されてしまう）
    if (enemy.tauntUntil && enemy.tauntUntil > Date.now()) limit = ENEMY_LEASH_RADIUS * 2;
    return Math.hypot(enemy.x - enemy.spawnX, enemy.y - enemy.spawnY) > limit;
}

function returnToSpawn(enemy) {
    // 最大距離まで行ったら元の場所に瞬間移動させる
    enemy.x = enemy.spawnX;
    enemy.y = enemy.spawnY;
}

function wander(enemy) {
    enemy.x += (Math.random() - 0.5) * ENEMY_WANDER_JITTER;
    enemy.y += (Math.random() - 0.5) * ENEMY_WANDER_JITTER;
}

// 指定マップにいる生存プレイヤーを { playerId -> player } で返す
function collectAlivePlayersOnMap(mapKey) {
    const result = {};
    for (const [playerId, p] of Object.entries(players)) {
        if (p.map === mapKey && p.hp > 0) {
            result[playerId] = { ...p, id: playerId };
        }
    }
    return result;
}

// AIが攻撃を選択した場合、射程内なら学習報酬を与えてプレイヤーにダメージを通知する
//
// 以前はここにクールダウンが無く、AIの行動ホールド(300ms)が空くたびに
// 攻撃可能になっていたため、敵が1秒に3回以上も攻撃してくる
// 「攻撃速度が速すぎる」状態になっていた。ENEMY_ATTACK_COOLDOWN_MS で
// 実際の攻撃間隔をAIの意思決定間隔から独立させる。
function tryAttack(io, aiManager, enemy, result, mapPlayers) {
    const boss = isBossType(enemy.type);
    const targetId = boss && enemy.attackWindupUntil > 0 ? enemy.attackWindupTargetId : result.targetPlayerId;
    const target = mapPlayers[targetId];
    if (!target) {
        if (boss) {
            enemy.attackWindupUntil = 0;
            enemy.attackWindupTargetId = null;
            enemy.attackWindup = null;
        }
        return;
    }

    const now = Date.now();
    const resolvingBossWindup = boss && enemy.attackWindupUntil > 0;
    if (resolvingBossWindup) {
        if (now < enemy.attackWindupUntil) return;
        const attack = enemy.attackWindup;
        enemy.attackWindupUntil = 0;
        enemy.attackWindupTargetId = null;
        enemy.attackWindup = null;
        if (!attack) return;
        const def = getEnemyStats(enemy.type);
        const hitTargets = Object.values(mapPlayers).filter(p => isInsideBossAttack(p, attack));
        hitTargets.forEach(hitTarget => applyAttack(hitTarget, attack.damageMultiplier || 1, def));
        return;
    }

    const def = getEnemyStats(enemy.type);
    const phase = selectBossPhase(enemy, enemy.bossPhases || []);
    const attackRange = phase.engageRange || (def?.size === 'boss' ? 160 : (def?.size === 'large' ? 100 : ENEMY_ATTACK_RANGE));
    const cooldownMs = phase.cooldownMs || ENEMY_ATTACK_COOLDOWN_MS;
    if (enemy.lastAttackTime && now - enemy.lastAttackTime < cooldownMs) {
        return;
    }

    // 煙幕（スモークボム）で命中率が下がっている間は、一定確率で空振りする（攻撃は消費される）
    if (enemy.missUntil && enemy.missUntil > now && Math.random() < (enemy.missChance || 0)) {
        enemy.lastAttackTime = now;
        return;
    }

    const distance = Math.hypot(enemy.x - target.x, enemy.y - target.y);
    if (distance < attackRange) {
        if (boss) {
            const windupMs = phase.windupMs || 500;
            const directionLength = Math.max(1, distance);
            const attack = {
                shape: phase.shape || 'circle',
                targetX: target.x,
                targetY: target.y,
                radius: phase.radius || 32,
                startX: enemy.x,
                startY: enemy.y,
                dirX: (target.x - enemy.x) / directionLength,
                dirY: (target.y - enemy.y) / directionLength,
                length: phase.length || attackRange,
                width: phase.width || 64,
                damageMultiplier: phase.damageMultiplier || 1,
            };
            enemy.lastAttackTime = now;
            enemy.attackWindupUntil = now + windupMs;
            enemy.attackWindupTargetId = target.id;
            enemy.attackWindup = attack;
            io.to(`map:${enemy.mapKey}`).emit("enemyAttackTelegraph", {
                enemyId: enemy.id,
                enemyType: enemy.type,
                ...attack,
                phaseId: phase.id,
                phaseName: phase.name,
                targetPlayerId: target.id,
                duration: windupMs
            });
            return;
        }
        enemy.lastAttackTime = now;
        applyAttack(target, 1, def);
    }

    function applyAttack(hitTarget, damageMultiplier, enemyDef) {
        const levelMult = getLevelDiffMultiplier(enemy.level, hitTarget.level);
        const damage = Math.max(1, Math.ceil(enemy.atk * levelMult * damageMultiplier));
        aiManager.notifyAttackHit(enemy.id, damage);
        let statusEffect = null;
        if (enemyDef?.statusEffect && Math.random() < (enemyDef.statusEffect.chance || 0)) {
            const { type, duration, tickDamage } = enemyDef.statusEffect;
            statusEffect = { type, duration, tickDamage };
        }
        findSocketByPlayerId(io, hitTarget.id)?.emit("enemyAttack", {
            enemyId: enemy.id,
            enemyType: enemy.type,
            damage,
            statusEffect
        });
    }
}

// クエスト用ボスは Q学習AIを使わず、単純な「近くのプレイヤーを追いかけて攻撃」で動かす。
// 以前はループ側でボスを丸ごとスキップしていたため、サーバー管理になったボスが
// 動かず攻撃もしてこなかった。
const BOSS_AGGRO_RADIUS = 250;   // px: この距離内のプレイヤーを追跡する
const BOSS_LEASH_RADIUS = 350;   // px: スポーン地点からこれ以上離れたら瞬間移動で帰還する
const BOSS_MOVE_SPEED = 70;      // px/秒

function updateBoss(io, aiManager, enemy, mapPlayers, mapKey) {
    const phase = selectBossPhase(enemy, enemy.bossPhases || []);
    if (enemy.bossPhaseIndex !== phase.index || enemy.bossPhaseId !== phase.id) {
        enemy.bossPhaseIndex = phase.index;
        enemy.bossPhaseId = phase.id;
        enemy.bossPhaseName = phase.name;
        io.to(`map:${mapKey}`).emit("bossPhaseChanged", {
            enemyId: enemy.id,
            phaseId: phase.id,
            phaseName: phase.name,
            phaseIndex: phase.index,
        });
    }
    // 最も近い生存プレイヤーを狙う（挑発中は挑発したプレイヤーを優先）
    let target = null;
    let nearest = Infinity;
    const taunter = (enemy.tauntUntil && enemy.tauntUntil > Date.now()) ? mapPlayers[enemy.tauntTargetId] : null;
    if (taunter) {
        target = taunter;
        nearest = Math.hypot(enemy.x - taunter.x, enemy.y - taunter.y);
    } else {
        for (const p of Object.values(mapPlayers)) {
            const d = Math.hypot(enemy.x - p.x, enemy.y - p.y);
            if (d < nearest) { nearest = d; target = p; }
        }
    }

    // noLeash の敵（無限の深淵のボスなど）は、距離に関係なく最も近いプレイヤーを追い続ける
    const noLeash = !!enemy.noLeash;
    const tooFar = !noLeash && Math.hypot(enemy.x - enemy.spawnX, enemy.y - enemy.spawnY) > BOSS_LEASH_RADIUS;

    const isTaunted = !!taunter;
    if (tooFar || !target || (!noLeash && nearest > BOSS_AGGRO_RADIUS && !isTaunted)) {
        // 最大距離を超えたか、近くに誰もいなければスポーン地点へ瞬間移動して戻る
        if (Math.hypot(enemy.x - enemy.spawnX, enemy.y - enemy.spawnY) > 5) returnToSpawn(enemy);
        return "idle";
    }

    // 攻撃範囲の少し手前まで近づく（範囲内なら立ち止まって攻撃）
    const def = getEnemyStats(enemy.type);
    const attackRange = phase.engageRange || (def?.size === 'boss' ? 160 : (def?.size === 'large' ? 100 : ENEMY_ATTACK_RANGE));
    if (enemy.attackWindupUntil > Date.now()) {
        // Hold position during the tell so the telegraph remains attached to the attacker.
    } else if (nearest > attackRange * 0.75) {
        const angle = Math.atan2(target.y - enemy.y, target.x - enemy.x);
        enemy.x += Math.cos(angle) * BOSS_MOVE_SPEED * MOVE_SCALE;
        enemy.y += Math.sin(angle) * BOSS_MOVE_SPEED * MOVE_SCALE;
    }

    enemy.mapKey = mapKey;
    tryAttack(io, aiManager, enemy, { targetPlayerId: target.id }, mapPlayers);
    return "chase";
}

function updateMapEnemies(io, aiManager, mapKey) {
    const mapEnemies = enemies[mapKey];
    if (!mapEnemies) return;

    const mapPlayers = collectAlivePlayersOnMap(mapKey);

    for (const enemy of Object.values(mapEnemies)) {
        if (isBossType(enemy.type)) {
            const isFrozen = enemy.frozenUntil && Date.now() < enemy.frozenUntil;
            const isParalyzed = enemy.paralyzedUntil && Date.now() < enemy.paralyzedUntil;
            if (isFrozen || isParalyzed) {
                enemy.attackWindupUntil = 0;
                enemy.attackWindupTargetId = null;
                enemy.attackWindup = null;
            }
            enemy.mapKey = mapKey;
            const action = (isFrozen || isParalyzed) ? "idle" : updateBoss(io, aiManager, enemy, mapPlayers, mapKey);
            io.to(`map:${mapKey}`).emit("enemyMoved", {
                id: enemy.id, x: enemy.x, y: enemy.y, action,
                phaseId: enemy.bossPhaseId, phaseName: enemy.bossPhaseName, phaseIndex: enemy.bossPhaseIndex,
            });
            continue;
        }

        // AI による行動決定（未登録などで結果が無い場合は null）
        // ※ 学習自体は凍結中も止めない（isLearning計算やQ値更新は継続する）
        const result = aiManager.updateEnemy(enemy.id, mapPlayers, mapEnemies);
        const isFrozen = enemy.frozenUntil && Date.now() < enemy.frozenUntil;
        const isParalyzed = enemy.paralyzedUntil && Date.now() < enemy.paralyzedUntil;
        const isImmobilized = isFrozen || isParalyzed;

        if (isImmobilized) {
            // 凍結中・麻痺中は移動も攻撃も行わない
        } else if (isTooFarFromSpawn(enemy, !!result?.targetPlayerId)) {
            returnToSpawn(enemy);
            const inst = aiManager.instances instanceof Map
                ? aiManager.instances.get(enemy.id)
                : aiManager.instances?.[enemy.id];
            if (inst) {
                inst.lastResult = null;
            }
        } else if (result) {
            enemy.x += result.dx * MOVE_SCALE;
            enemy.y += result.dy * MOVE_SCALE;
        } else {
            wander(enemy);
        }

        if (!isImmobilized && result?.shouldAttack && result.targetPlayerId) {
            tryAttack(io, aiManager, enemy, result, mapPlayers);
        }

        // 同じマップの全プレイヤーに位置を同期
        io.to(`map:${mapKey}`).emit("enemyMoved", {
            id: enemy.id,
            x: enemy.x,
            y: enemy.y,
            action: result?.action || "idle"
        });
    }
}

function logAIStats(aiManager) {
    const stats = aiManager.getAllStats();
    if (Object.keys(stats).length === 0) return;

    console.log("[ServerAI] Learning Stats:");
    for (const [type, s] of Object.entries(stats)) {
        console.log(`  [${type}] ε=${s.epsilon} updates=${s.updateCount} episodes=${s.episodeCount} qSize=${s.qTableSize} avgReward=${s.avgReward}`);
    }
}

// 敵のAI駆動ループを開始する（サーバーが稼働している限り学習し続ける）
function startEnemyLoop({ io, aiManager, saveAIData }) {
    setInterval(() => {
        // 固定マップに加えて、無限の深淵のインスタンス（abyss:<roomId>）など実行中に増減するマップも動かす
        const mapKeys = new Set([...KNOWN_MAPS, ...Object.keys(enemies)]);
        mapKeys.forEach(mapKey => updateMapEnemies(io, aiManager, mapKey));

        // 定期的にAIデータを自動保存
        aiManager.checkAutoSave(saveAIData);
    }, AI_UPDATE_INTERVAL);

    setInterval(() => logAIStats(aiManager), AI_STATS_LOG_INTERVAL);
}

module.exports = { startEnemyLoop };
