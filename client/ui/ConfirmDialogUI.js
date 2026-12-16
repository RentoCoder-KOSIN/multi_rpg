import { UI_FONT } from '../fontConfig.js';
import BaseWindowUI from './BaseWindowUI.js';

/** 最終決定が必要な操作を確認する共通ダイアログ。 */
export default class ConfirmDialogUI extends BaseWindowUI {
    constructor(scene) {
        super(scene, {
            title: '操作の確認', width: scene.isMobile ? 300 : 440, height: scene.isMobile ? 280 : 260, depth: 400000,
            themeColor: 0xe94560, overlayAlpha: 0.65,
        });
        this.opts = null;
        this.swallowUntil = 0;
    }

    isBlocking() {
        return this.isOpen || Date.now() < this.swallowUntil;
    }

    createUI() {
        if (this.container) return;
        this.createWindow();
        const h = this.config.height;
        this.titleText = this.container.list.find(o => o instanceof Phaser.GameObjects.Text && o.y < -h / 2 + 50);
        this.messageText = this.scene.add.text(0, -10, '', {
            fontSize: '15px', fontFamily: UI_FONT, color: '#ffffff', align: 'center',
            wordWrap: { width: this.config.width - 56 }, lineSpacing: 8,
        }).setOrigin(0.5);
        this.container.add(this.messageText);

        const button = (x, label, color, action) => {
            const buttonWidth = this.scene.isMobile ? 132 : 150;
            const buttonHeight = this.scene.isMobile ? 48 : 44;
            const y = h / 2 - (this.scene.isMobile ? 52 : 45);
            const bg = this.scene.add.rectangle(x, y, buttonWidth, buttonHeight, color, 0.95)
                .setStrokeStyle(2, 0xffffff, 0.8).setInteractive({ useHandCursor: true });
            const text = this.scene.add.text(x, y, label, {
                fontSize: '13px', fontFamily: UI_FONT, color: '#ffffff',
            }).setOrigin(0.5);
            bg.on('pointerdown', (p, lx, ly, e) => { e?.stopPropagation(); action(); });
            this.container.add([bg, text]);
            return { bg, text };
        };
        const buttonOffset = this.scene.isMobile ? 72 : 90;
        this.confirmButton = button(-buttonOffset, '決定', 0x2e8b57, () => this.confirm());
        button(buttonOffset, 'キャンセル', 0x8b2e2e, () => this.cancel());

        this.scene.input.keyboard.on('keydown', event => {
            if (!this.isOpen) return;
            this.swallowUntil = Date.now() + 80;
            if (event.code === 'Enter' || event.code === 'NumpadEnter') this.confirm();
            else if (event.code === 'Escape') this.cancel();
        });
    }

    show(opts = {}) {
        if (!this.container) this.createUI();
        this.opts = opts;
        this.titleText?.setText(opts.title || '操作の確認');
        this.messageText.setText(opts.message || 'この操作を実行しますか？');
        this.confirmButton.text.setText(opts.confirmLabel || '決定');
        if (!this.isOpen) {
            this.isOpen = true;
            this.open();
        }
        this.swallowUntil = Date.now() + 80;
    }

    confirm() {
        if (!this.isOpen) return;
        const callback = this.opts?.onConfirm;
        this.hideDialog();
        callback?.();
    }

    cancel() {
        if (!this.isOpen) return;
        this.hideDialog();
        this.opts?.onCancel?.();
    }

    hideDialog() {
        this.swallowUntil = Date.now() + 80;
        this.isOpen = false;
        super.close();
    }

    close() {
        this.swallowUntil = Date.now() + 80;
        super.close();
    }
}
