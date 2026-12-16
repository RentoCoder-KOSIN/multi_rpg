import { UI_FONT } from '../fontConfig.js';
import { pinToScreen } from '../utils/screenFixed.js';
import { UI_LAYOUT } from './uiLayout.js';
import { getUILayout } from './UILayoutManager.js';
import { getSafeAreaInsets } from '../utils/safeArea.js';
import { setCircleHitArea } from '../utils/hitArea.js';

// Menu buttons. To add a button, add one line here.
//   ui: name of the scene property that holds the window (must have toggle())
const MENU_ITEMS = [
    { icon: '🎒', label: 'Inv', key: 'I', color: '#e94560', ui: 'inventoryUI' },
    { icon: '🛡️', label: 'Equ', key: 'S', color: '#4a90e2', ui: 'equipmentUI' },
    { icon: '📊', label: 'Sta', key: 'P', color: '#ffd700', ui: 'statAllocationUI' },
    { icon: '📜', label: 'Qst', key: 'Q', color: '#00ccaa', ui: 'questLogUI' },
    { icon: '🔮', label: 'Skl', key: 'K', color: '#533483', ui: 'skillManagerUI' },
    { icon: '🔨', label: 'Crf', key: 'B', color: '#ffaa00', ui: 'craftingUI' },
    { icon: '🏆', label: 'Ach', key: 'U', color: '#ffd700', ui: 'achievementUI' },
    { icon: '📚', label: 'Dex', key: 'X', color: '#65c9a5', ui: 'monsterCodexUI' },
    { icon: '📕', label: 'Gear', key: 'G', color: '#d5a85b', ui: 'equipmentCodexUI' },
    { icon: '🤝', label: 'Trd', key: 'R', color: '#44aaff', ui: 'tradeUI' },
    { icon: '👥', label: 'Pty', key: 'V', color: '#00ff00', ui: 'partyUI' },
    { icon: '💬', label: 'Chat', key: 'T', color: '#c080ff', ui: 'chatUI' },
    { icon: '⚙️', label: 'Set', key: 'O', color: '#aaaaaa', ui: 'settingsUI' },
    { icon: '🧭', label: 'Guide', key: 'H', color: '#ffbb44', ui: 'tutorialGuideUI' },
    { icon: '📖', label: 'Help', key: 'H', color: '#ffbb44', ui: 'keyGuideWindowUI' }
];

const ITEM_RADIUS = 32;
const ITEM_SPACING = 68;
const ITEM_GAP_FROM_TOGGLE = 10;

export default class SideMenuUI {
    constructor(scene) {
        this.scene = scene;
        this.isExpanded = false;
        this.container = null;
        this.buttons = [];
        this.createUI();
    }

    createUI() {
        // The toggle button is round; its radius comes from the layout size
        const menuWidth = UI_LAYOUT?.menu?.size?.w || 46;
        const toggleRadius = menuWidth / 2;

        // Container origin = center of the toggle button (position is managed by UILayoutManager)
        this.container = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(300000);
        pinToScreen(this.container);
        const layout = getUILayout(this.scene);
        this.safeInsets = getSafeAreaInsets(this.scene);
        if (this.scene.isMobile) layout.define('menu', {
            anchor: 'bottom-center', margin: { x: (this.safeInsets.left - this.safeInsets.right) / 2, y: 34 + this.safeInsets.bottom },
            size: { w: 52, h: 52 }, origin: { x: 0.5, y: 0.5 }
        });
        layout.register('menu', this.container);

        // Toggle button (hamburger)
        this.toggleBtn = this.scene.add.container(0, 0);
        const toggleBg = this.scene.add.circle(0, 0, toggleRadius, 0x1a1a2e, 0.9).setStrokeStyle(3, 0x4a90e2);
        const toggleIcon = this.scene.add.text(0, -5, '☰', {
            fontSize: '20px', color: '#ffffff', fontFamily: 'Arial'
        }).setOrigin(0.5);
        const toggleLabel = this.scene.add.text(0, 12, this.scene.isMobile ? 'MENU' : '[M]', {
            fontSize: '9px', color: '#ffd700', fontFamily: UI_FONT
        }).setOrigin(0.5);

        this.toggleBtn.add([toggleBg, toggleIcon, toggleLabel]);

        // Large hit area (mobile friendly)
        const hitSize = toggleRadius * 2;
        const toggleHitArea = this.scene.add.rectangle(0, 0, hitSize, hitSize, 0x000000, 0)
            .setInteractive({ useHandCursor: true });
        this.toggleBtn.add(toggleHitArea);
        this.toggleBtn.sendToBack(toggleHitArea);
        this.toggleBtn.sendToBack(toggleBg);

        toggleHitArea.on('pointerdown', (pointer, x, y, event) => {
            if (event) event.stopPropagation();
            this.toggle();
        });
        toggleHitArea.on('pointerover', () => toggleBg.setStrokeStyle(3, 0xffffff));
        toggleHitArea.on('pointerout', () => toggleBg.setStrokeStyle(4, 0x4a90e2));

        this.container.add(this.toggleBtn);

        if (this.scene.isMobile) {
            this.chatButton = this.createDockButton(-68, '💬', 'CHAT', 0xc080ff, () => this.scene.chatUI?.toggle());
            this.chatBadge = this.scene.add.text(16, -18, '', {
                fontSize: '10px', color: '#ffffff', backgroundColor: '#e94560', padding: { x: 4, y: 1 }
            }).setOrigin(0.5).setVisible(false);
            this.chatButton.add(this.chatBadge);
            this.talkButton = this.createDockButton(68, '✦', 'TALK', 0xffd45c, () => this.scene.handleInteraction?.());
            this.setTalkAvailable(false);
        }

        // Item list (hidden at first). Expands downward under the toggle button.
        this.menuItems = this.scene.add.container(0, 0).setVisible(false);
        this.container.add(this.menuItems);

        if (this.scene.isMobile) {
            const width = (this.scene.scale.gameSize || this.scene.scale).width;
            const panel = this.scene.add.rectangle(0, -250, Math.min(width - 16, 390), 490, 0x0b1324, 0.97)
                .setStrokeStyle(2, 0x4a90e2, 0.9).setInteractive();
            panel.on('pointerdown', (pointer, x, y, event) => event?.stopPropagation());
            this.menuItems.add(panel);
            const gapX = Math.min(62, Math.max(46, (width - 130) / 2));
            MENU_ITEMS.filter(item => item.ui !== 'chatUI').forEach((item, index) => {
                const col = index % 2;
                const row = Math.floor(index / 2);
                const x = col === 0 ? -gapX : gapX;
                const y = -438 + row * 60;
                this.buttons.push(this.createItemButton(item, { x, y }, true));
            });
        } else {
            MENU_ITEMS.forEach((item, index) => {
                const y = toggleRadius + ITEM_GAP_FROM_TOGGLE + ITEM_RADIUS + index * ITEM_SPACING;
                this.buttons.push(this.createItemButton(item, { x: 0, y }));
            });
        }
    }

    createDockButton(x, icon, label, color, action) {
        const btn = this.scene.add.container(x, 0);
        const bg = this.scene.add.circle(0, 0, 20, 0x101c2b, 0.78).setStrokeStyle(2, color, 0.85);
        const glyph = this.scene.add.text(0, -4, icon, { fontSize: '18px', color: '#ffffff' }).setOrigin(0.5);
        const caption = this.scene.add.text(0, 11, label, {
            fontSize: '7px', color: '#ffffff', fontFamily: UI_FONT, stroke: '#101c2b', strokeThickness: 2
        }).setOrigin(0.5);
        btn.add([bg, glyph, caption]);
        btn.setSize(44, 44);
        setCircleHitArea(btn, 22);
        btn.on('pointerdown', (pointer, x, y, event) => {
            event?.stopPropagation();
            bg.setFillStyle(color, 0.42);
            action();
        });
        btn.on('pointerup', () => bg.setFillStyle(0x101c2b, 0.78));
        btn.on('pointerout', () => bg.setFillStyle(0x101c2b, 0.78));
        this.container.add(btn);
        return btn;
    }

    setChatBadge(count) {
        this.chatBadge?.setText(count > 99 ? '99+' : String(count)).setVisible(count > 0);
    }

    /** 右側の操作ボタン。NPCの近くでは TALK、施設の中では OPEN になる。 */
    setTalkAvailable(available, label = 'TALK') {
        if (!this.talkButton) return;
        const caption = this.talkButton.list[2];
        if (caption.text !== label) caption.setText(label);
        const visible = !!available;
        this.talkButton.setVisible(visible);
        if (this.talkButton.input) this.talkButton.input.enabled = visible;
    }

    createItemButton(item, position, mobile = false) {
        const radius = mobile ? 26 : ITEM_RADIUS;
        const hit = radius * 2;
        const color = Phaser.Display.Color.HexStringToColor(item.color).color;

        const btn = this.scene.add.container(position.x, position.y);
        const bg = this.scene.add.circle(0, 0, radius, 0x1a1a2e, 0.96).setStrokeStyle(2, color);
        const icon = this.scene.add.text(0, mobile ? -8 : -5, item.icon, { fontSize: mobile ? '22px' : '28px' }).setOrigin(0.5);
        const keyLabel = this.scene.add.text(0, mobile ? 14 : 20, mobile ? item.label : `[${item.key}]`, {
            fontSize: mobile ? '11px' : '11px', fontFamily: UI_FONT, color: '#ffffff'
        }).setOrigin(0.5);

        btn.add([bg, icon, keyLabel]);
        btn.setSize(hit, hit);
        btn.setInteractive({ useHandCursor: true });

        btn.on('pointerdown', (pointer, x, y2, event) => {
            if (event) event.stopPropagation();
            const target = this.scene[item.ui];
            if (target && target.toggle) target.toggle();
            this.toggle(); // close the menu
        });
        btn.on('pointerover', () => {
            bg.setStrokeStyle(3, 0xffffff);
            btn.setScale(1.1);
        });
        btn.on('pointerout', () => {
            bg.setStrokeStyle(2, color);
            btn.setScale(1);
        });

        this.menuItems.add(btn);
        return btn;
    }

    toggle() {
        this.isExpanded = !this.isExpanded;

        if (this.isExpanded) {
            this.menuItems.setVisible(true);
            this.menuItems.setAlpha(0);
            this.menuItems.y = -20;

            this.scene.tweens.add({
                targets: this.menuItems,
                alpha: 1,
                y: 0,
                duration: 200,
                ease: 'Back.easeOut'
            });
            this.scene.tweens.add({ targets: this.toggleBtn, angle: 90, duration: 200 });
        } else {
            this.scene.tweens.add({
                targets: this.menuItems,
                alpha: 0,
                y: -20,
                duration: 150,
                ease: 'Power2.easeIn',
                onComplete: () => this.menuItems.setVisible(false)
            });
            this.scene.tweens.add({ targets: this.toggleBtn, angle: 0, duration: 200 });
        }
    }
}
