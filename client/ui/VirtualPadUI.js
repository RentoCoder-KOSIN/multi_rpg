import { UI_FONT } from '../fontConfig.js';
import { pinToScreen } from '../utils/screenFixed.js';
import { getUILayout } from './UILayoutManager.js';
import { beginBasicAim } from '../systems/aim.js';
import { TOTAL_SKILL_SLOTS } from '../gameConstants.js';
import { SKILLS } from '../data/skills.js';
import { ITEMS } from '../data/items.js';
import { getSkillCooldownMs, getSkillMpCost } from '../systems/combat.js';
import { getSafeAreaInsets } from '../utils/safeArea.js';
import { setCircleHitArea } from '../utils/hitArea.js';

const VIRTUAL_CONTROLS_DEPTH = 1600;
const VIRTUAL_CONTROLS_CHILD_DEPTH = VIRTUAL_CONTROLS_DEPTH + 1;
export default class VirtualPadUI {
    constructor(scene) {
        this.scene = scene;
        this.container = null;
        this.skillPage = 0;
        this.actionButtons = [];
        this.createUI();
    }

    createUI() {
        // Position is managed by UILayoutManager (bottom-right, stacked above the skill dial)
        // Keep touch UI in an isolated screen-space root. Every interactive
        // object is pinned individually (including nested button children),
        // so Phaser's hit test and rendering use the same camera transform.
        this.container = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(VIRTUAL_CONTROLS_DEPTH);
        pinToScreen(this.container);
        getUILayout(this.scene).register('virtualPad', this.container);

        this.scene.touchMovement = { x: 0, y: 0 };
        this.movementContainer = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(VIRTUAL_CONTROLS_DEPTH);
        pinToScreen(this.movementContainer);
        getUILayout(this.scene).register('virtualDpad', this.movementContainer);
        this.createJoystick();

        // Hold to show the attack range, then release to perform the basic attack.
        const attackOwner = 'touch-basic-attack';
        this.createActionButton(-25, 0, '攻撃', '#ff9b6b',
            () => beginBasicAim(this.scene, attackOwner), 'Basic attack', {
                onRelease: () => this.scene.releaseAim(attackOwner),
                onCancel: () => this.scene.cancelAim(attackOwner)
            }, this.container, 42);

        // Four skill shortcuts per page. Page controls expose all eight saved slots.
        this.createSkillButton(-125, -75, '1', 0);
        this.createSkillButton(-110, -155, '2', 1);
        this.createSkillButton(-40, -195, '3', 2);
        this.createSkillButton(-5, -110, '4', 3);

        this.pageContainer = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(VIRTUAL_CONTROLS_DEPTH);
        pinToScreen(this.pageContainer);
        getUILayout(this.scene).register('mobileSkillPages', this.pageContainer);
        const pageBg = this.scene.add.rectangle(56, 18, 112, 36, 0x101c2b, 0.78).setStrokeStyle(1, 0x9fcfff, 0.55);
        this.pageContainer.add(pageBg);
        this.createActionButton(18, 18, '◀', '#9fcfff', () => this.changeSkillPage(-1), 'Previous skills', {}, this.pageContainer, 15);
        this.skillPageText = this.scene.add.text(56, 18, '1/2', {
            fontSize: '13px', color: '#ffffff', fontFamily: UI_FONT, stroke: '#000000', strokeThickness: 3
        }).setOrigin(0.5).setScrollFactor(0).setDepth(VIRTUAL_CONTROLS_CHILD_DEPTH);
        this.pageContainer.add(this.skillPageText);
        this.createActionButton(94, 18, '▶', '#9fcfff', () => this.changeSkillPage(1), 'Next skills', {}, this.pageContainer, 15);
        this.pageContainer.setVisible(false);
        this._questExpanded = false;
        this._mapExpanded = false;
        this.syncPageVisibility = () => this.pageContainer?.setVisible(!this._questExpanded && !this._mapExpanded);
        this.scene.events.on('mobile-quest-toggle', this.onQuestToggle = expanded => {
            this._questExpanded = !!expanded;
            this.syncPageVisibility();
        });
        this.scene.events.on('mobile-minimap-toggle', this.onMapToggle = expanded => {
            this._mapExpanded = !!expanded;
            this.syncPageVisibility();
        });
        this.scene.events.once('shutdown', () => {
            this.scene.events.off('mobile-quest-toggle', this.onQuestToggle);
            this.scene.events.off('mobile-minimap-toggle', this.onMapToggle);
        });
        this.syncPageVisibility();

        this.fitControlsToWidth();
        this.scene.scale.on('resize', this.fitControlsToWidth, this);
        this.scene.events.once('shutdown', () => this.scene.scale.off('resize', this.fitControlsToWidth, this));
        this._lastSkillRefresh = 0;
        this.scene.events.on('update', this.update, this);
        this.scene.events.once('shutdown', () => this.scene.events.off('update', this.update, this));
        this.cancelButtonsOnPointerCancel = event => {
            this.actionButtons.forEach(({ btn, bg, handlers, tint, idleAlpha }) => {
                if (!btn._pressed || btn._nativePointerId !== event.pointerId) return;
                btn._pressed = false;
                btn._pointerId = null;
                btn._nativePointerId = null;
                btn.setScale(1);
                bg.setFillStyle(tint, idleAlpha);
                handlers.onCancel?.();
            });
        };
        this.scene.game.canvas.addEventListener('pointercancel', this.cancelButtonsOnPointerCancel);
        this.scene.events.once('shutdown', () => this.scene.game.canvas.removeEventListener('pointercancel', this.cancelButtonsOnPointerCancel));
    }

    fitControlsToWidth() {
        const { width, height } = this.scene.scale.gameSize || this.scene.scale;
        const safe = getSafeAreaInsets(this.scene);
        const usableWidth = width - safe.left - safe.right;
        const usableHeight = height - safe.top - safe.bottom;
        // The pad needs about 250 game pixels vertically (skill buttons above
        // attack). Fit against both axes so short landscape screens do not
        // push the controls off-screen. Insets and margins below use this same
        // game-space scale, which keeps the visible edge consistent at any size.
        const scale = Math.min(1, usableWidth / 400, usableHeight / 360);
        // Keep the joystick's visible and interactive area away from the screen edge,
        // where browser safe areas and rounded phone corners make touches unreliable.
        const stickCenterX = safe.left + Math.min(usableWidth * 0.22, 130 * scale) + 18 * scale;
        const stickCenterY = height - safe.bottom - 74 * scale;
        this.movementContainer?.setScale(scale).setPosition(stickCenterX - 144 * scale, stickCenterY - 85 * scale);
        // The rightmost skill button reaches 36px from the container origin
        // including its glow and hit area, so reserve at least that much room.
        this.container?.setScale(scale).setPosition(width - 40 * scale - safe.right, height - 58 * scale - safe.bottom);
        const pageLayout = getUILayout(this.scene);
        if (this.pageContainer) {
            const mapSize = this.scene.minimapUI?.mobileExpanded
                ? Math.min(180, usableWidth - 24)
                : Math.min(120, Math.max(82, usableWidth * 0.3));
            pageLayout.define('mobileSkillPages', {
                anchor: 'top-right', margin: { x: 15 + safe.right, y: 23 + safe.top + mapSize },
                size: { w: 112, h: 36 }
            });
        }
    }

    createJoystick() {
        const cx = 144;
        const cy = 85;
        this.joystickRadius = 56;
        this.joystickPointerId = null;
        this.joystickBase = this.scene.add.circle(cx, cy, 66, 0x236084, 0.18).setStrokeStyle(2, 0xc2ecff, 0.55);
        this.joystickInner = this.scene.add.circle(cx, cy, 45, 0x65b9df, 0.08).setStrokeStyle(1, 0xa9e5ff, 0.28);
        // Match the visible base edge; the transparent hit target must not extend past it.
        this.joystickHitTarget = setCircleHitArea(this.scene.add.circle(cx, cy, 66, 0xffffff, 0), 66);
        this.joystickThumbGlow = this.scene.add.circle(cx, cy, 34, 0x5deaff, 0.2);
        this.joystickThumb = this.scene.add.circle(cx, cy, 25, 0x80eaff, 0.72).setStrokeStyle(2, 0xe8fbff, 0.92);
        this.joystickThumbHighlight = this.scene.add.circle(cx - 7, cy - 8, 7, 0xffffff, 0.48);
        this.movementContainer.add([this.joystickBase, this.joystickInner, this.joystickHitTarget,
            this.joystickThumbGlow, this.joystickThumb, this.joystickThumbHighlight]);
        this.joystickHitTarget.on('pointerdown', (pointer, localX, localY, event) => {
            event?.stopPropagation();
            this.joystickPointerId = pointer.id;
            this.joystickNativePointerId = pointer.event?.pointerId;
            try { pointer.event?.target?.setPointerCapture?.(this.joystickNativePointerId); } catch { /* capture is optional */ }
            this.updateJoystick(pointer);
        });
        this.joystickMoveHandler = pointer => {
            if (this.joystickPointerId === pointer.id && pointer.isDown) this.updateJoystick(pointer);
        };
        this.joystickUpHandler = pointer => {
            if (this.joystickPointerId !== pointer.id) return;
            this.joystickPointerId = null;
            this.joystickNativePointerId = null;
            this.joystickThumb.setPosition(cx, cy);
            this.joystickThumbGlow.setPosition(cx, cy);
            this.joystickThumbHighlight.setPosition(cx - 7, cy - 8);
            this.scene.touchMovement = { x: 0, y: 0 };
        };
        this.joystickCancelHandler = event => {
            if (this.joystickNativePointerId !== event.pointerId) return;
            this.joystickPointerId = null;
            this.joystickNativePointerId = null;
            this.joystickThumb.setPosition(cx, cy);
            this.joystickThumbGlow.setPosition(cx, cy);
            this.joystickThumbHighlight.setPosition(cx - 7, cy - 8);
            this.scene.touchMovement = { x: 0, y: 0 };
        };
        this.scene.game.canvas.addEventListener('pointercancel', this.joystickCancelHandler);
        this.scene.input.on('pointermove', this.joystickMoveHandler);
        this.scene.input.on('pointerup', this.joystickUpHandler);
        this.scene.input.on('pointerupoutside', this.joystickUpHandler);
        this.scene.events.once('shutdown', () => {
            this.scene.input.off('pointermove', this.joystickMoveHandler);
            this.scene.input.off('pointerup', this.joystickUpHandler);
            this.scene.input.off('pointerupoutside', this.joystickUpHandler);
            this.scene.game.canvas.removeEventListener('pointercancel', this.joystickCancelHandler);
        });
    }

    updateJoystick(pointer) {
        // Phaser pointer.x/y and GameObject/container positions are both in
        // game coordinates. Convert through the container's world transform
        // so scaling, parent transforms and camera scroll factor are handled
        // exactly once (the old hand-written scale inversion drifted when the
        // container was resized or transformed).
        const cx = 144;
        const cy = 85;
        const matrix = this.movementContainer.getWorldTransformMatrix();
        const center = matrix.transformPoint(cx, cy);
        const xUnit = matrix.transformPoint(cx + 1, cy);
        const yUnit = matrix.transformPoint(cx, cy + 1);
        const det = (xUnit.x - center.x) * (yUnit.y - center.y) - (yUnit.x - center.x) * (xUnit.y - center.y);
        if (Math.abs(det) < 1e-8) return;
        const screenDx = pointer.x - center.x;
        const screenDy = pointer.y - center.y;
        let dx = (screenDx * (yUnit.y - center.y) - screenDy * (yUnit.x - center.x)) / det;
        let dy = ((xUnit.x - center.x) * screenDy - (xUnit.y - center.y) * screenDx) / det;
        const length = Math.hypot(dx, dy);
        if (length > this.joystickRadius) {
            dx *= this.joystickRadius / length;
            dy *= this.joystickRadius / length;
        }
        this.joystickThumb.setPosition(cx + dx, cy + dy);
        this.joystickThumbGlow.setPosition(cx + dx, cy + dy);
        this.joystickThumbHighlight.setPosition(cx + dx - 7, cy + dy - 8);
        const magnitude = Phaser.Math.Clamp(length / this.joystickRadius, 0, 1);
        const normalized = length > 0 ? { x: dx / length, y: dy / length } : { x: 0, y: 0 };
        this.scene.touchMovement = {
            x: length > 10 ? normalized.x * magnitude : 0,
            y: length > 10 ? normalized.y * magnitude : 0
        };
    }

    setMove(direction, pressed) {
        if (this.scene.touchMovement) this.scene.touchMovement[direction] = pressed;
    }

    changeSkillPage(direction) {
        const pageCount = Math.ceil(TOTAL_SKILL_SLOTS / 4);
        this.skillPage = (this.skillPage + direction + pageCount) % pageCount;
        this.skillPageText?.setText(`${this.skillPage + 1}/${pageCount}`);
        this.refreshSkillButtons();
    }

    update(time) {
        if (time - this._lastSkillRefresh < 120) return;
        this._lastSkillRefresh = time;
        this.refreshSkillButtons();
    }

    refreshSkillButtons() {
        const player = this.scene.player;
        if (!player?.stats || !this.skillButtons) return;
        const now = Date.now();
        this.skillButtons.forEach(({ btn, slotIndex }) => {
            const skillId = player.stats.activeSkills?.[this.skillPage * 4 + slotIndex];
            const itemId = typeof skillId === 'string' && skillId.startsWith('item:') ? skillId.slice(5) : null;
            const skill = skillId && !itemId ? SKILLS[skillId] : null;
            const item = itemId ? ITEMS[itemId] : null;
            const itemCount = itemId ? (player.stats.inventory || []).reduce((sum, entry) =>
                sum + ((typeof entry === 'string' ? entry : entry.id) === itemId
                    ? (typeof entry === 'string' ? 1 : entry.count || 1) : 0), 0) : 0;
            const icon = skill?.icon || (item ? (item.stats?.healMp ? '🔷' : '🧪') : '＋');
            btn._skillIcon.setText(icon);
            const mpCost = skill ? getSkillMpCost(player, skill) : 0;
            const readyMp = !mpCost || player.stats.mp >= mpCost;
            const lastUse = skillId ? (player.skillCooldowns[skillId] || 0) : 0;
            const cd = skill ? getSkillCooldownMs(player, skill) : 700;
            const remaining = skillId ? Math.max(0, cd - (now - lastUse)) : 0;
            const ready = !!skillId && readyMp && remaining <= 0 && (!itemId || itemCount > 0);
            btn._skillIcon.setAlpha(ready ? 1 : 0.48);
            btn._skillBg.setStrokeStyle(2, !readyMp ? 0x8d9aff : (ready ? 0x8df5c2 : 0x8b9bb5), 0.9);
            btn._skillCost.setText(skill ? `MP${mpCost}` : (item ? `×${itemCount}` : ''));
            btn._cooldownText.setText(remaining > 0 ? `${(remaining / 1000).toFixed(1)}` : '');
            btn._cooldownText.setVisible(remaining > 0);
            btn._skillBg.setFillStyle(skill ? 0x173847 : (item ? 0x344052 : 0x263447), ready ? 0.58 : 0.75);
            btn._cooldownRing.clear();
            if (remaining > 0 && cd > 0) {
                const progress = remaining / cd;
                btn._cooldownRing.lineStyle(4, 0x07111b, 0.76);
                btn._cooldownRing.beginPath();
                btn._cooldownRing.arc(0, 0, 29, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress, false);
                btn._cooldownRing.strokePath();
            }
        });
    }

    createSkillButton(x, y, label, slotIndex) {
        const owner = `pad-skill-${slotIndex}`;
        const btn = this.createActionButton(x, y, label, '#5eff5e', () => this.scene.beginSkillAim(this.skillPage * 4 + slotIndex, owner), `Skill ${slotIndex + 1}`, {
            onRelease: () => this.scene.releaseAim(owner),
            onCancel: () => this.scene.cancelAim(owner)
        });
        btn._skillBg = btn._buttonBg;
        btn._skillIcon = btn._labelText;
        btn._cooldownRing = this.scene.add.graphics();
        btn._cooldownText = this.scene.add.text(0, -4, '', {
            fontSize: '13px', color: '#ffffff', fontFamily: UI_FONT, stroke: '#000000', strokeThickness: 3
        }).setOrigin(0.5);
        btn._skillCost = this.scene.add.text(0, 24, '', {
            fontSize: '9px', color: '#a9d7ff', fontFamily: UI_FONT, stroke: '#000000', strokeThickness: 2
        }).setOrigin(0.5);
        btn.add([btn._cooldownRing, btn._cooldownText, btn._skillCost]);
        btn.moveTo(btn._cooldownRing, 3);
        this.skillButtons ||= [];
        this.skillButtons.push({ btn, slotIndex });
        return btn;
    }

    // handlers.onRelease: ボタン上で指/マウスを離した時。handlers.onCancel: ボタンの外に出た時
    createActionButton(x, y, label, color, action, name, handlers = {}, target = this.container, radius = 35) {
        const btn = this.scene.add.container(x, y);
        const tint = Phaser.Display.Color.HexStringToColor(color).color;
        const outerGlow = this.scene.add.circle(0, 0, radius + 6, tint, 0.13);
        const bg = this.scene.add.circle(0, 0, radius, tint, name === 'Basic attack' ? 0.78 : 0.3)
            .setStrokeStyle(2, 0xe7f6ff, name === 'Basic attack' ? 0.78 : 0.48);
        const inner = this.scene.add.circle(0, 0, radius - 6, name === 'Basic attack' ? 0xe87424 : tint,
            name === 'Basic attack' ? 0.82 : 0.22).setStrokeStyle(1, tint, 0.92);
        const iconLabel = name === 'Basic attack' ? '⚔' : label;
        const txt = this.scene.add.text(0, name === 'Basic attack' ? -5 : 0, iconLabel, {
            fontSize: name === 'Basic attack' ? '30px' : (radius <= 23 ? '20px' : '24px'),
            color: '#ffffff', fontFamily: UI_FONT, stroke: '#10202d', strokeThickness: 2
        }).setOrigin(0.5);
        btn.add([outerGlow, bg, inner, txt]);
        if (name === 'Basic attack') {
            const hint = this.scene.add.text(0, 25, 'ATTACK', {
                fontSize: '8px', color: '#fff4e8', fontFamily: UI_FONT, stroke: '#59250c', strokeThickness: 2
            }).setOrigin(0.5);
            btn.add(hint);
        }
        btn.setName(name);
        // The transparent child is the actual input object. Phaser's debug
        // outline and hit testing then share the same local-to-world transform
        // as the drawn circle, including container scale and screen pinning.
        const hitTarget = setCircleHitArea(
            this.scene.add.circle(0, 0, radius + 6, 0xffffff, 0), radius + 6);
        btn.add(hitTarget);
        const idleAlpha = name === 'Basic attack' ? 0.78 : 0.3;
        this.actionButtons.push({ btn, bg, handlers, tint, idleAlpha });
        btn._buttonBg = bg;
        btn._labelText = txt;
        btn._outerGlow = outerGlow;

        hitTarget.on('pointerdown', pointer => {
            // Ignore a second finger landing on the same button while it is held.
            if (btn._pressed) return;
            btn._pressed = true;
            btn._pointerId = pointer.id;
            btn._nativePointerId = pointer.event?.pointerId;
            try { pointer.event?.target?.setPointerCapture?.(btn._nativePointerId); } catch { /* optional */ }
            bg.setFillStyle(tint, 0.86);
            action();
        });
        hitTarget.on('pointerup', pointer => {
            // Phaser emits pointerup for each active touch to every interactive
            // object. Only the finger that pressed this button may release it.
            if (!btn._pressed || btn._pointerId !== pointer.id) return;
            btn._pressed = false;
            btn._pointerId = null;
            btn._nativePointerId = null;
            bg.setFillStyle(tint, idleAlpha);
            if (handlers.onRelease) handlers.onRelease();
        });
        hitTarget.on('pointerout', (pointer) => {
            if (btn._pressed && btn._pointerId !== pointer.id) return;
            bg.setFillStyle(tint, idleAlpha);
            // 指を離した時にも pointerout が来るので、まだ押したまま外へ出た時だけ中断扱いにする
            if (handlers.onCancel && btn._pressed) {
                btn._pressed = false;
                btn._pointerId = null;
                btn._nativePointerId = null;
                handlers.onCancel();
            }
        });

        pinToScreen(btn);
        target.add(btn);
        return btn;
    }
}
