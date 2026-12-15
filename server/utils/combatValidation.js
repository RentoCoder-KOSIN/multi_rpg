const MAX_PLAYER_ATTACK_RANGE = 560; // Longest defined skill range is 500px.
const MAX_EFFECT_DURATION_MS = 5000;
const MAX_PACKET_DAMAGE = 1_000_000;

function validateEnemyHit({ player, mapKey, enemy, damage }) {
    if (!player || !enemy || !mapKey || player.map !== mapKey || enemy.mapKey && enemy.mapKey !== mapKey) {
        return { ok: false, reason: "invalid_target" };
    }
    if (!(player.hp > 0)) return { ok: false, reason: "player_down" };
    if (![player.x, player.y, enemy.x, enemy.y].every(Number.isFinite)) {
        return { ok: false, reason: "invalid_position" };
    }
    const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    if (distance > MAX_PLAYER_ATTACK_RANGE) return { ok: false, reason: "out_of_range" };

    const amount = Number(damage);
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_PACKET_DAMAGE) {
        return { ok: false, reason: "invalid_damage" };
    }
    return { ok: true, damage: Math.min(Math.floor(amount), Math.max(0, Math.floor(enemy.hp))) };
}

function sanitizeStatusDuration(value) {
    const duration = Number(value);
    if (!Number.isFinite(duration) || duration <= 0) return 0;
    return Math.min(MAX_EFFECT_DURATION_MS, Math.floor(duration));
}

function applyControlStatus(enemy, type, duration, { boss = false, now = Date.now() } = {}) {
    if (!enemy || !["freeze", "paralyze"].includes(type) || duration <= 0) {
        return { applied: false, resisted: false, endTime: 0, resistUntil: enemy?.controlResistUntil || 0 };
    }
    const activeUntil = Math.max(enemy.frozenUntil || 0, enemy.paralyzedUntil || 0);
    if (activeUntil > now || (boss && (enemy.controlResistUntil || 0) > now)) {
        const activeType = (enemy.frozenUntil || 0) > now ? "freeze" : ((enemy.paralyzedUntil || 0) > now ? "paralyze" : null);
        return { applied: false, resisted: true, type: activeType, endTime: activeUntil, resistUntil: enemy.controlResistUntil || activeUntil };
    }

    const endTime = now + duration;
    if (type === "freeze") enemy.frozenUntil = endTime;
    else enemy.paralyzedUntil = endTime;
    if (boss) enemy.controlResistUntil = endTime + 2500;
    return { applied: true, resisted: false, type, endTime, resistUntil: enemy.controlResistUntil || 0 };
}

module.exports = { validateEnemyHit, sanitizeStatusDuration, applyControlStatus, MAX_PLAYER_ATTACK_RANGE, MAX_EFFECT_DURATION_MS, MAX_PACKET_DAMAGE };
