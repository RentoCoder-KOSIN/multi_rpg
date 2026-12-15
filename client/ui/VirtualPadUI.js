import { UI_FONT } from '../fontConfig.js';
import { pinToScreen } from '../utils/screenFixed.js';
import { getUILayout } from './UILayoutManager.js';
export default class VirtualPadUI {
    constructor(scene) {
        this.scene = scene;
        this.container = null;
        this.createUI();
    }

    createUI() {
        // Position is managed by UILayoutManager (bottom-right, stacked above the skill dial)
        this.container = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(150000);
        pinToScreen(this.container);
        getUILayout(this.scene).register('virtualPad', this.container);

        this.scene.touchMovement = { left: false, right: false, up: false, down: false };
        this.movementContainer = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(150000);
        pinToScreen(this.movementContainer);
        getUILayout(this.scene).register('virtualDpad', this.movementContainer);
        this.createActionButton(72, 0, '◀', '#8bd3ff', () => this.setMove('left', true), 'Move left', { onRelease: () => this.setMove('left', false), onCancel: () => this.setMove('left', false) }, this.movementContainer);
        this.createActionButton(216, 0, '▶', '#8bd3ff', () => this.setMove('right', true), 'Move right', { onRelease: () => this.setMove('right', false), onCancel: () => this.setMove('right', false) }, this.movementContainer);
        this.createActionButton(144, -72, '▲', '#8bd3ff', () => this.setMove('up', true), 'Move up', { onRelease: () => this.setMove('up', false), onCancel: () => this.setMove('up', false) }, this.movementContainer);
        this.createActionButton(144, 72, '▼', '#8bd3ff', () => this.setMove('down', true), 'Move down', { onRelease: () => this.setMove('down', false), onCancel: () => this.setMove('down', false) }, this.movementContainer);

        // 会話ボタン (Cキー相当)
        this.createActionButton(-100, 0, '💬', '#ffff00', () => {
            this.scene.handleInteraction();
        }, 'Talk');

        // スキルボタン 1, 2, 3：押している間は範囲表示、離したら発動（指をボタンの外へ滑らせると中断）
        this.createSkillButton(0, -100, '1', 0);
        this.createSkillButton(60, -60, '2', 1);
        this.createSkillButton(100, 0, '3', 2);

        this.fitControlsToWidth();
        this.scene.scale.on('resize', this.fitControlsToWidth, this);
        this.scene.events.once('shutdown', () => this.scene.scale.off('resize', this.fitControlsToWidth, this));
    }

    fitControlsToWidth() {
        const width = (this.scene.scale.gameSize || this.scene.scale).width;
        this.movementContainer?.setScale(Math.min(1, Math.max(0.65, (width - 24) / 288)));
        this.container?.setScale(Math.min(1, Math.max(0.65, (width - 24) / 270)));
    }

    setMove(direction, pressed) {
        if (this.scene.touchMovement) this.scene.touchMovement[direction] = pressed;
    }

    createSkillButton(x, y, label, slotIndex) {
        const owner = `pad-skill-${slotIndex}`;
        this.createActionButton(x, y, label, '#5eff5e', () => this.scene.beginSkillAim(slotIndex, owner), `Skill ${slotIndex + 1}`, {
            onRelease: () => this.scene.releaseAim(owner),
            onCancel: () => this.scene.cancelAim(owner)
        });
    }

    // handlers.onRelease: ボタン上で指/マウスを離した時。handlers.onCancel: ボタンの外に出た時
    createActionButton(x, y, label, color, action, name, handlers = {}, target = this.container) {
        const btn = this.scene.add.container(x, y);
        const bg = this.scene.add.circle(0, 0, 35, 0x1a1a2e, 0.6).setStrokeStyle(3, color);
        const txt = this.scene.add.text(0, 0, label, {
            fontSize: '24px', color: '#ffffff', fontFamily: UI_FONT
        }).setOrigin(0.5);

        btn.add([bg, txt]);
        btn.setSize(70, 70);
        btn.setInteractive({ useHandCursor: true });

        btn.on('pointerdown', () => {
            btn._pressed = true;
            bg.setFillStyle(color, 0.4);
            action();
        });
        btn.on('pointerup', () => {
            btn._pressed = false;
            bg.setFillStyle(0x1a1a2e, 0.6);
            if (handlers.onRelease) handlers.onRelease();
        });
        btn.on('pointerout', (pointer) => {
            bg.setFillStyle(0x1a1a2e, 0.6);
            // 指を離した時にも pointerout が来るので、まだ押したまま外へ出た時だけ中断扱いにする
            if (handlers.onCancel && btn._pressed) {
                btn._pressed = false;
                handlers.onCancel();
            }
        });

        target.add(btn);
    }
}
