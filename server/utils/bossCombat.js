function selectBossPhase(enemy, phaseDefs = []) {
    const maxHp = Math.max(1, Number(enemy.maxHp) || 1);
    const ratio = Math.max(0, Number(enemy.hp) || 0) / maxHp;
    let phase = { id: "phase_1", name: "戦闘中", threshold: 1 };
    let index = 0;
    phaseDefs.forEach((candidate, i) => {
        if (ratio <= candidate.threshold) {
            phase = candidate;
            index = i + 1;
        }
    });
    return { ...phase, index };
}

function isInsideBossAttack(player, attack) {
    const x = Number(player?.x), y = Number(player?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (attack.shape === "line") {
        const dx = x - attack.startX;
        const dy = y - attack.startY;
        const along = dx * attack.dirX + dy * attack.dirY;
        const across = Math.abs(dx * attack.dirY - dy * attack.dirX);
        return along >= 0 && along <= attack.length && across <= attack.width / 2;
    }
    return Math.hypot(x - attack.targetX, y - attack.targetY) <= (attack.radius || 32);
}

module.exports = { selectBossPhase, isInsideBossAttack };
