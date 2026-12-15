/** Render a server-authored boss attack warning and a short anticipatory body motion. */
export function showBossAttackTelegraph(scene, data) {
    if (!scene?.add || !Number.isFinite(data?.targetX) || !Number.isFinite(data?.targetY)) return;
    const duration = Phaser.Math.Clamp(Number(data.duration) || 500, 250, 1200);
    const targetX = Number(data.targetX);
    const targetY = Number(data.targetY);
    const color = 0xff453a;

    const sigil = scene.add.sprite(targetX, targetY, 'boss-telegraph')
        .setScale(0.72).setAlpha(0.92).setBlendMode(Phaser.BlendModes.ADD).setDepth(targetY + 89);
    sigil.play('boss-telegraph-pulse');

    const marker = scene.add.graphics().setDepth(targetY + 90);
    marker.fillStyle(color, 0.08);
    marker.fillCircle(targetX, targetY, 32);
    marker.lineStyle(3, color, 0.95);
    marker.strokeCircle(targetX, targetY, 32);
    marker.lineStyle(1, 0xffd8a8, 0.8);
    marker.strokeCircle(targetX, targetY, 39);

    const attacker = scene.networkManager?.getEnemies?.()?.[data.enemyId];
    if (attacker?.active) {
        const line = scene.add.graphics().setDepth(Math.max(attacker.y, targetY) + 89);
        line.lineStyle(2, color, 0.72);
        line.beginPath();
        line.moveTo(attacker.x, attacker.y - 8);
        line.lineTo(targetX, targetY);
        line.strokePath();
        scene.tweens.add({ targets: line, alpha: 0, duration, onComplete: () => line.destroy() });

        // All clients see the same wind-up. The tint is brief, and the slight lean conveys intent.
        const dx = targetX - attacker.x;
        const dy = targetY - attacker.y;
        const originalAngle = attacker.angle;
        const lean = Phaser.Math.Clamp(Phaser.Math.RadToDeg(Math.atan2(dy, dx)) * 0.08, -8, 8);
        scene.tweens.add({
            targets: attacker,
            angle: originalAngle + lean,
            duration: Math.min(180, duration * 0.42),
            yoyo: true,
            onComplete: () => { if (attacker.active) attacker.setAngle(originalAngle); }
        });
    }

    const danger = scene.add.text(targetX, targetY - 54, '!', {
        fontFamily: 'sans-serif', fontSize: '22px', color: '#fff0cb',
        stroke: '#8d1720', strokeThickness: 5, fontStyle: 'bold'
    }).setOrigin(0.5).setDepth(targetY + 91);
    scene.tweens.add({ targets: [marker, danger], alpha: 0.32, duration: 110, yoyo: true, repeat: Math.max(0, Math.floor(duration / 220) - 1) });
    scene.time.delayedCall(duration, () => {
        if (sigil.active) sigil.destroy();
        if (marker.active) marker.destroy();
        if (danger.active) danger.destroy();
    });
}
