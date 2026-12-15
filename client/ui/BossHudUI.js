import { UI_FONT } from '../fontConfig.js';
import { getEnemyStats, getEnemyDisplayName } from '../data/enemyStats.js';
import { findNearbyBoss } from '../utils/bossHudTarget.mjs';

/** A camera fixed boss status panel shared by local and server managed encounters. */
export default class BossHudUI {
    constructor(scene) {
        this.scene = scene;
        if (!scene.anims.exists('boss-telegraph-pulse')) {
            scene.anims.create({
                key: 'boss-telegraph-pulse',
                frames: scene.anims.generateFrameNumbers('boss-telegraph', { start: 0, end: 3 }),
                frameRate: 8,
                repeat: -1
            });
        }
        const { width } = scene.scale;
        const centerX = width / 2;
        const y = 48;
        this.background = scene.add.rectangle(centerX, y + 18, 360, 48, 0x100d18, 0.88)
            .setStrokeStyle(2, 0x9b2938, 0.95).setScrollFactor(0).setDepth(10000).setVisible(false);
        this.title = scene.add.text(centerX, y - 1, '', {
            fontFamily: UI_FONT, fontSize: '14px', color: '#ffe4a3',
            stroke: '#210b12', strokeThickness: 3, fontStyle: 'bold'
        }).setOrigin(0.5).setScrollFactor(0).setDepth(10001).setVisible(false);
        this.track = scene.add.rectangle(centerX, y + 31, 320, 10, 0x34232a, 1)
            .setScrollFactor(0).setDepth(10001).setVisible(false);
        this.fill = scene.add.rectangle(centerX - 160, y + 31, 320, 8, 0xc52f43, 1)
            .setOrigin(0, 0.5).setScrollFactor(0).setDepth(10002).setVisible(false);
        this.phase = scene.add.text(centerX, y + 47, '', {
            fontFamily: UI_FONT, fontSize: '10px', color: '#f4c7cc',
            stroke: '#160b10', strokeThickness: 2
        }).setOrigin(0.5).setScrollFactor(0).setDepth(10002).setVisible(false);
        this.lastBoss = null;
        this.wasEnraged = false;
        this.barWidth = 320;
        this.onResize = gameSize => this.layout(gameSize.width);
        scene.scale.on('resize', this.onResize);
        this.layout(width);
        scene.events.once('shutdown', this.destroy, this);
    }

    layout(width = this.scene.scale.width) {
        const x = width / 2;
        this.barWidth = Math.min(320, Math.max(160, width - 48));
        this.background.setX(x);
        this.background.setDisplaySize(this.barWidth + 40, 48);
        this.title.setX(x);
        this.track.setX(x);
        this.track.setDisplaySize(this.barWidth, 10);
        this.fill.setX(x - this.barWidth / 2);
        this.phase.setX(x);
    }

    update() {
        const candidates = [
            ...Object.values(this.scene.networkManager?.getEnemies?.() || {}),
            ...(Array.isArray(this.scene.enemies) ? this.scene.enemies : [])
        ].filter(enemy => enemy?.active && (getEnemyStats(enemy.type)?.size === 'boss' || getEnemyStats(enemy.type)?.size === 'huge'));
        // A map snapshot may contain bosses far away. Only show the encounter
        // panel when the local player is close enough to participate.
        const boss = findNearbyBoss(candidates, this.scene.player);
        if (!boss) return this.setVisible(false);

        const maxHp = Math.max(1, Number(boss.maxHp) || 1);
        const hp = Phaser.Math.Clamp(Number(boss.hp) || 0, 0, maxHp);
        const ratio = hp / maxHp;
        const enraged = ratio <= 0.3;
        const name = `${getEnemyDisplayName(boss.type)}  ·  Lv.${boss.level || 1}`;
        if (boss !== this.lastBoss) this.wasEnraged = false;
        if (boss !== this.lastBoss || this.title.text !== name) {
            this.title.setText(name);
            this.lastBoss = boss;
        }
        this.fill.width = this.barWidth * ratio;
        this.fill.setFillStyle(enraged ? 0xf04b36 : ratio <= 0.6 ? 0xd88d32 : 0xc52f43);
        const phaseName = boss.phaseName;
        this.phase.setText(phaseName && phaseName !== '戦闘中'
            ? `${phaseName}  •  HP ${Math.round(ratio * 100)}%`
            : enraged ? '危険域  •  HP 30%以下' : ratio <= 0.6 ? '戦闘中  •  HP 60%以下' : '戦闘中');
        this.setVisible(true);
        if (enraged && !this.wasEnraged) {
            this.scene.tweens.add({ targets: [this.background, this.title], alpha: 0.62, duration: 110, yoyo: true, repeat: 2 });
        }
        this.wasEnraged = enraged;
    }

    setVisible(visible) {
        for (const item of [this.background, this.title, this.track, this.fill, this.phase]) item.setVisible(visible);
    }

    destroy() {
        this.scene?.scale?.off('resize', this.onResize);
        for (const item of [this.background, this.title, this.track, this.fill, this.phase]) item?.destroy();
    }
}
