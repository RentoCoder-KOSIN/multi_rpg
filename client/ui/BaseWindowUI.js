import { UI_FONT } from '../fontConfig.js';
import { pinToScreen } from '../utils/screenFixed.js';
export default class BaseWindowUI {
    constructor(scene, config = {}) {
        this.scene = scene;
        this.config = {
            width: 600,
            height: 480,
            title: 'WINDOW',
            depth: 100000,
            overlayAlpha: 0.4,
            themeColor: 0x4a90e2,
            titleColor: '#ffffff',
            titleStroke: 0xe94560,
            ...config
        };
        this.fullScreen = !!this.config.fullScreen;

        this.isOpen = false;
        this.container = null;
        this.overlay = null;
        this.bgGfx = null;
    }

    createWindow() {
        if (this.container) return;

        const { width: sceneWidth, height: sceneHeight } = this.scene.scale;
        if (this.fullScreen) {
            this.config.width = sceneWidth;
            this.config.height = sceneHeight;
            this.config.overlayAlpha = 0;
        }
        const { width, height, depth, overlayAlpha, title, titleColor, titleStroke } = this.config;

        // 1. Overlay
        this.overlay = this.scene.add.rectangle(0, 0, sceneWidth, sceneHeight, 0x000000, overlayAlpha)
            .setOrigin(0).setScrollFactor(0).setDepth(depth - 1).setInteractive().setVisible(false);
        // Removed: this.overlay.on('pointerdown', () => this.toggle()); (User wants to stop accidental closes)

        // 2. Main Container
        this.container = this.scene.add.container(sceneWidth / 2, sceneHeight / 2);
        this.container.setScrollFactor(0).setDepth(depth).setVisible(false);
        pinToScreen(this.container); // keep child hit areas fixed to the screen

        // ゲーム解像度が変わった（ウィンドウのリサイズ等）時に、オーバーレイと中央位置を合わせ直す
        this._onGameResize = (gameSize) => {
            if (!this.overlay?.active || !this.container?.active) return;
            this.overlay.setSize(gameSize.width, gameSize.height);
            if (this.overlay.input?.hitArea) this.overlay.input.hitArea.setSize(gameSize.width, gameSize.height);
            this.container.setPosition(gameSize.width / 2, gameSize.height / 2);
            this.fitWindowToScreen(gameSize.width, gameSize.height);
            if (this.fullScreen) {
                this.config.width = gameSize.width;
                this.config.height = gameSize.height;
                this.blocker?.setSize(gameSize.width, gameSize.height);
                if (this.blocker?.input?.hitArea) this.blocker.input.hitArea.setSize(gameSize.width, gameSize.height);
                this.drawBackground(gameSize.width, gameSize.height);
            }
        };
        this.scene.scale.on('resize', this._onGameResize);
        this.scene.events.once('shutdown', () => this.scene.scale.off('resize', this._onGameResize));

        // 3. Background
        this.bgGfx = this.scene.add.graphics();
        this.drawBackground(width, height);
        this.container.add(this.bgGfx);

        // 3.1. Hit Blocking Area (invisible rectangle at the back of container)
        // This prevents clicks on the window from reaching the map, but allows clicks on internal buttons.
        this.blocker = this.scene.add.rectangle(0, 0, width, height, 0x000000, 0)
            .setInteractive()
            .on('pointerdown', (pointer, x, y, event) => {
                if (event) event.stopPropagation();
            });
        this.container.add(this.blocker);
        this.container.sendToBack(this.blocker);
        this.container.sendToBack(this.bgGfx);

        // 4. Header / Title
        const titleText = this.scene.add.text(0, -height / 2 + 35, title, {
            fontSize: '22px', fontFamily: UI_FONT, color: titleColor,
            stroke: '#' + titleStroke.toString(16).padStart(6, '0'), strokeThickness: 4
        }).setOrigin(0.5);
        this.container.add(titleText);

        // 5. Close Button
        const closeBtn = this.scene.add.text(width / 2 - 35, -height / 2 + 35, '✕', {
            fontSize: '24px', fontFamily: 'Arial', color: '#ffffff', style: 'bold'
        }).setOrigin(0.5).setInteractive({ useHandCursor: true });
        closeBtn.on('pointerdown', () => this.toggle());
        closeBtn.on('pointerover', () => closeBtn.setScale(1.2).setColor('#ff4b2b'));
        closeBtn.on('pointerout', () => closeBtn.setScale(1).setColor('#ffffff'));
        this.container.add(closeBtn);
        this.fitWindowToScreen(sceneWidth, sceneHeight);

        // 6. Common Keyboard Input
        this.scene.input.keyboard.on('keydown', (event) => {
            if (this.isOpen && event.code === 'Escape') {
                const confirmDialog = this.scene.confirmDialog;
                if (confirmDialog && confirmDialog !== this && confirmDialog.isBlocking()) return;
                // 個数ダイアログが開いている間（と閉じた直後）のEscは、ダイアログだけを閉じる
                const dlg = this.scene.quantityDialog;
                if (dlg && dlg !== this && dlg.isBlocking()) return;
                this.toggle();
            }
        });
    }

    getFitScale(screenWidth = this.scene.scale.width, screenHeight = this.scene.scale.height) {
        if (this.fullScreen) return 1;
        const scale = Math.min(1, (screenWidth - 16) / this.config.width, (screenHeight - 16) / this.config.height);
        return Math.max(0.35, scale);
    }

    // 画面中央基準で作った一覧マスクを、ウィンドウと同じ倍率に縮める
    fitMask(maskShape) {
        const { width, height } = this.scene.scale;
        const scale = this.getFitScale();
        maskShape.setScale(scale).setPosition(width / 2 * (1 - scale), height / 2 * (1 - scale));
    }

    fitWindowToScreen(screenWidth, screenHeight) {
        if (!this.container || this.fullScreen) return;
        this.container.setScale(this.getFitScale(screenWidth, screenHeight));
    }

    drawBackground(width, height) {
        if (!this.bgGfx) return;
        this.bgGfx.clear();

        const themeColor = this.config.themeColor;

        if (this.fullScreen) {
            this.bgGfx.fillStyle(0x10182b, 0.98);
            this.bgGfx.fillRect(-width / 2, -height / 2, width, height);
            this.bgGfx.lineStyle(3, themeColor, 0.85);
            this.bgGfx.lineBetween(-width / 2, -height / 2 + 66, width / 2, -height / 2 + 66);
            return;
        }

        // Pseudo Glow
        this.bgGfx.lineStyle(6, themeColor, 0.2);
        this.bgGfx.strokeRoundedRect(-width / 2 - 3, -height / 2 - 3, width + 6, height + 6, 20);

        // Main Panel
        this.bgGfx.fillStyle(0x16213e, 0.95);
        this.bgGfx.fillRoundedRect(-width / 2, -height / 2, width, height, 20);

        // Border
        this.bgGfx.lineStyle(3, 0x0f3460, 1);
        this.bgGfx.strokeRoundedRect(-width / 2, -height / 2, width, height, 20);

        // Header Decor Line
        this.bgGfx.lineStyle(2, themeColor, 0.5);
        this.bgGfx.lineBetween(-width / 2 + 40, -height / 2 + 70, width / 2 - 40, -height / 2 + 70);
    }

    toggle() {
        if (!this.container) {
            if (typeof this.createUI === 'function') {
                this.createUI();
            } else {
                this.createWindow();
            }
        }
        this.isOpen = !this.isOpen;

        if (this.isOpen) {
            this.open();
        } else {
            this.close();
        }
    }

    open() {
        this.isOpen = true;
        this.container.setVisible(true);
        if (this.overlay) this.overlay.setVisible(true);

        if (this.scene.player?.body) this.scene.player.setVelocity(0, 0);

        // Open Animation
        const fitScale = this.getFitScale();
        this.container.setScale(fitScale * 0.8);
        this.container.setAlpha(0);
        this.scene.tweens.add({
            targets: this.container,
            scale: fitScale,
            alpha: 1,
            duration: 200,
            ease: 'Back.easeOut',
            onComplete: () => {
                this.container.setScale(fitScale);
                this.updateInteractiveAreas();
            }
        });
    }

    updateInteractiveAreas() {
        // Override this in child classes if needed to refresh interactive areas
        // This ensures hit areas are correctly positioned after container transformations
    }

    close() {
        this.isOpen = false;
        // Animation before hide
        this.scene.tweens.add({
            targets: this.container,
            scale: this.getFitScale() * 0.9,
            alpha: 0,
            duration: 150,
            ease: 'Power2.easeIn',
            onComplete: () => {
                if (!this.isOpen) {
                    this.container.setVisible(false);
                    if (this.overlay) this.overlay.setVisible(false);
                }
            }
        });
    }

    destroy() {
        if (this.container) this.container.destroy();
        if (this.overlay) this.overlay.destroy();
    }
}
