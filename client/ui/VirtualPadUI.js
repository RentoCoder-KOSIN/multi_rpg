import { UI_FONT } from '../fontConfig.js';
import { pinToScreen } from '../utils/screenFixed.js';
import { getUILayout } from './UILayoutManager.js';
import { beginBasicAim } from '../systems/aim.js';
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
        this.createJoystick();

        // 会話ボタン (Cキー相当)
        this.createActionButton(-280, 0, '💬', '#ffff00', () => {
            this.scene.handleInteraction();
        }, 'Talk');

        // Hold to show the attack range, then release to perform the basic attack.
        const attackOwner = 'touch-basic-attack';
        this.createActionButton(-280, -160, '攻撃', '#ff9b6b',
            () => beginBasicAim(this.scene, attackOwner), 'Basic attack', {
                onRelease: () => this.scene.releaseAim(attackOwner),
                onCancel: () => this.scene.cancelAim(attackOwner)
            });

        // スキルボタン 1, 2, 3：押している間は範囲表示、離したら発動（指をボタンの外へ滑らせると中断）
        this.createSkillButton(-230, -100, '1', 0);
        this.createSkillButton(-170, -60, '2', 1);
        this.createSkillButton(-110, 0, '3', 2);

        this.fitControlsToWidth();
        this.scene.scale.on('resize', this.fitControlsToWidth, this);
        this.scene.events.once('shutdown', () => this.scene.scale.off('resize', this.fitControlsToWidth, this));
    }

    fitControlsToWidth() {
        const width = (this.scene.scale.gameSize || this.scene.scale).width;
        this.movementContainer?.setScale(Math.min(1, Math.max(0.65, (width - 24) / 288)));
        this.container?.setScale(Math.min(1, Math.max(0.65, (width - 24) / 270)));
    }

    createJoystick() {
        const cx = 144;
        const cy = 85;
        this.joystickRadius = 56;
        this.joystickPointerId = null;
        this.joystickBase = this.scene.add.circle(cx, cy, 68, 0x101827, 0.48)
            .setStrokeStyle(3, 0x8bd3ff, 0.78)
            .setInteractive(new Phaser.Geom.Circle(0, 0, 68), Phaser.Geom.Circle.Contains);
        this.joystickThumb = this.scene.add.circle(cx, cy, 30, 0x8bd3ff, 0.68).setStrokeStyle(2, 0xffffff, 0.9);
        this.movementContainer.add([this.joystickBase, this.joystickThumb]);
        this.joystickBase.on('pointerdown', (pointer, localX, localY, event) => {
            event?.stopPropagation();
            this.joystickPointerId = pointer.id;
            this.updateJoystick(pointer);
        });
        this.joystickMoveHandler = pointer => {
            if (this.joystickPointerId === pointer.id && pointer.isDown) this.updateJoystick(pointer);
        };
        this.joystickUpHandler = pointer => {
            if (this.joystickPointerId !== pointer.id) return;
            this.joystickPointerId = null;
            this.joystickThumb.setPosition(cx, cy);
            this.scene.touchMovement = { left: false, right: false, up: false, down: false };
        };
        this.scene.input.on('pointermove', this.joystickMoveHandler);
        this.scene.input.on('pointerup', this.joystickUpHandler);
        this.scene.input.on('pointerupoutside', this.joystickUpHandler);
        this.scene.events.once('shutdown', () => {
            this.scene.input.off('pointermove', this.joystickMoveHandler);
            this.scene.input.off('pointerup', this.joystickUpHandler);
            this.scene.input.off('pointerupoutside', this.joystickUpHandler);
        });
    }

    updateJoystick(pointer) {
        const scale = this.movementContainer.scaleX || 1;
        const cx = 144;
        const cy = 85;
        let dx = (pointer.x - this.movementContainer.x) / scale - cx;
        let dy = (pointer.y - this.movementContainer.y) / scale - cy;
        const length = Math.hypot(dx, dy);
        if (length > this.joystickRadius) {
            dx *= this.joystickRadius / length;
            dy *= this.joystickRadius / length;
        }
        this.joystickThumb.setPosition(cx + dx, cy + dy);
        const active = length > 10;
        this.scene.touchMovement = {
            left: active && dx < -12,
            right: active && dx > 12,
            up: active && dy < -12,
            down: active && dy > 12
        };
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
        btn.setName(name);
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
