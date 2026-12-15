const BOSS_HUD_RANGE = 640;

/** Return the nearest active boss that is close enough to be an encounter. */
export function findNearbyBoss(candidates, player, maxRange = BOSS_HUD_RANGE) {
    if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.y)) return null;
    let nearest = null;
    let nearestDistance = maxRange;
    for (const enemy of candidates) {
        if (!enemy?.active || !(Number(enemy.hp) > 0)
            || !Number.isFinite(enemy.x) || !Number.isFinite(enemy.y)) continue;
        const distance = Math.hypot(enemy.x - player.x, enemy.y - player.y);
        if (distance <= nearestDistance) {
            nearest = enemy;
            nearestDistance = distance;
        }
    }
    return nearest;
}

export { BOSS_HUD_RANGE };
