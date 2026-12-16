import { UI_FONT } from '../fontConfig.js';
import { QUESTS, QUEST_CATEGORIES } from "../data/quests.js";
import BaseWindowUI from "./BaseWindowUI.js";

// ギルドのクエストボード。
// 以前はQuestManagerにstartQuest/finishQuestがあるだけで、それを呼び出す
// UIがどこにも存在しなかった（quests.jsの nextQuest チェーンで自動的に
// 次のクエストが始まるだけ）。ここでプレイヤーが自分の意志で
// 「受注する／報告する」を選べるようにする。
export default class GuildQuestBoardUI extends BaseWindowUI {
    constructor(scene) {
        super(scene, {
            title: '📜 クエストボード',
            width: 620,
            height: 480,
            depth: 100000,
            themeColor: 0xffd700
        });

        this.selectedIndex = 0;
        this.rows = []; // { id, mode: 'available' | 'active' | 'turnin', box }
        this.maskShape = null;
        this.keyHandler = null;
        this.activeCategory = 'all'; // カテゴリフィルター（'all' | 'main' | 'sub' | 'normal' | 'unique'）
        this.tabObjects = []; // タブUIオブジェクト一覧
    }

    createUI() {
        if (this.container?.active) return;
        // A shutdown scene may leave a destroyed container reference behind.
        // Rebuild it instead of trying to attach a new mask/tween to it.
        if (this.container && !this.container.active) {
            this.container = null;
            this.overlay = null;
            this.maskShape = null;
        }
        this.createWindow();

        const panelWidth = this.config.width;
        const panelHeight = this.config.height;

        // ===== カテゴリフィルタータブ =====
        this._buildCategoryTabs(panelWidth, panelHeight);

        this.descText = this.scene.add.text(0, panelHeight / 2 - 25,
            this.scene.isMobile ? '一覧をスワイプ  |  タップで受注・報告' : '↑↓ / ホイールで選択  |  Enter / クリックで受注・報告', {
            fontSize: '11px', fontFamily: UI_FONT, color: '#aaaaaa'
        }).setOrigin(0.5);
        this.container.add(this.descText);

        const { width: sceneWidth, height: sceneHeight } = this.scene.scale;
        this.maskShape = this.scene.add.graphics();
        this.maskShape.setScrollFactor(0);
        this.maskShape.fillStyle(0xffffff);
        this.maskShape.fillRect(sceneWidth / 2 - panelWidth / 2 + 20, sceneHeight / 2 - 150, panelWidth - 40, 320);
        this.maskShape.setVisible(false);
        this.fitMask(this.maskShape);
        const mask = this.maskShape.createGeometryMask();

        this.listContainer = this.scene.add.container(0, 0);
        this.listContainer.setMask(mask);
        this.container.add(this.listContainer);

        this.keyHandler = (event) => {
            if (!this.isOpen) return;
            if (event.code === 'ArrowDown') {
                this.selectedIndex = Math.min(this.rows.length - 1, this.selectedIndex + 1);
                this.updateSelection();
            } else if (event.code === 'ArrowUp') {
                this.selectedIndex = Math.max(0, this.selectedIndex - 1);
                this.updateSelection();
            } else if (event.code === 'Enter') {
                this.activateSelected();
            }
        };
        this.scene.input.keyboard.on('keydown', this.keyHandler);

        this.wheelHandler = (pointer, gameObjects, deltaX, deltaY) => {
            if (!this.isOpen) return;
            if (deltaY > 0) {
                this.selectedIndex = Math.min(this.rows.length - 1, this.selectedIndex + 1);
                this.updateSelection();
            } else if (deltaY < 0) {
                this.selectedIndex = Math.max(0, this.selectedIndex - 1);
                this.updateSelection();
            }
        };
        this.scene.input.on('wheel', this.wheelHandler);
        this._boardTouchMove = pointer => {
            const drag = this._boardTouchDrag;
            if (!drag || drag.id !== pointer.id || !pointer.isDown) return;
            const scale = this.container.scaleY || 1;
            const delta = (pointer.y - drag.startY) / scale;
            if (Math.abs(delta) > 7) drag.moved = true;
            if (!drag.moved) return;
            const maxScroll = Math.max(0, this.rows.length * 80 - 320 / scale);
            this.listContainer.y = Phaser.Math.Clamp(drag.startListY + delta, -maxScroll, 0);
        };
        this._boardTouchUp = pointer => {
            const drag = this._boardTouchDrag;
            if (!drag || drag.id !== pointer.id) return;
            this._boardTouchDrag = null;
            const index = this._pendingBoardTap;
            this._pendingBoardTap = null;
            if (drag.moved) return;
            if (Number.isInteger(index)) {
                this.selectedIndex = index;
                this.updateSelection();
                this.activateSelected();
            }
        };
        this.scene.input.on('pointermove', this._boardTouchMove);
        this.scene.input.on('pointerup', this._boardTouchUp);
        this.scene.input.on('pointerupoutside', this._boardTouchUp);
        // マップ移動でUI本体はPhaserが破棄するが、キーボード監視とマスクの参照は
        // 明示的に解放しないと次回のギルド訪問時に古いUIを触ることがある。
        this.scene.events.once('shutdown', () => this.destroy());
    }

    _buildCategoryTabs(panelWidth, panelHeight) {
        const tabs = [
            { key: 'all',    label: 'すべて',    color: '#ffffff', hex: 0x4a90e2 },
            { key: 'main',   label: '🌟メイン',   color: '#ffd700', hex: 0xffd700 },
            { key: 'sub',    label: '📋サブ',     color: '#66aaff', hex: 0x66aaff },
            { key: 'normal', label: '♻️ノーマル', color: '#66cc66', hex: 0x66cc66 },
            { key: 'unique', label: '💎ユニーク', color: '#cc66ff', hex: 0xcc66ff }
        ];

        const tabW = 102;
        const tabH = 26;
        const gap = 8;
        const totalW = tabs.length * tabW + (tabs.length - 1) * gap;
        const startX = -totalW / 2 + tabW / 2;
        const tabY = -178;

        this.tabObjects = [];

        tabs.forEach((tab, index) => {
            const x = startX + index * (tabW + gap);
            const tabContainer = this.scene.add.container(x, tabY);

            const bg = this.scene.add.graphics();
            tabContainer.add(bg);

            const text = this.scene.add.text(0, 0, tab.label, {
                fontSize: '11px',
                fontFamily: UI_FONT,
                color: tab.color,
                style: 'bold'
            }).setOrigin(0.5);
            tabContainer.add(text);

            tabContainer.setSize(tabW, tabH);
            tabContainer.setInteractive({ useHandCursor: true });
            tabContainer.on('pointerdown', (pointer, localX, localY, event) => {
                if (event) event.stopPropagation();
                if (this.activeCategory === tab.key) return;
                this.activeCategory = tab.key;
                this._updateTabHighlight();
                this.selectedIndex = 0;
                this.refreshList();
                this.updateSelection();
            });

            this.container.add(tabContainer);
            this.tabObjects.push({ key: tab.key, container: tabContainer, bg, text, info: tab, tabW, tabH });
        });

        this._updateTabHighlight();
    }

    _updateTabHighlight() {
        this.tabObjects.forEach(({ key, bg, info, tabW, tabH }) => {
            bg.clear();
            const isActive = this.activeCategory === key;
            if (isActive) {
                bg.fillStyle(info.hex, 0.35);
                bg.fillRoundedRect(-tabW / 2, -tabH / 2, tabW, tabH, 6);
                bg.lineStyle(2, info.hex, 1);
                bg.strokeRoundedRect(-tabW / 2, -tabH / 2, tabW, tabH, 6);
            } else {
                bg.fillStyle(0x0f1b29, 0.6);
                bg.fillRoundedRect(-tabW / 2, -tabH / 2, tabW, tabH, 6);
                bg.lineStyle(1, 0x4a90e2, 0.3);
                bg.strokeRoundedRect(-tabW / 2, -tabH / 2, tabW, tabH, 6);
            }
        });
    }

    open() {
        if (!this.scene?.sys?.isActive()) return;
        if (!this.container) this.createUI();
        if (!this.listContainer?.active) return;
        this.scene.tweens.killTweensOf(this.listContainer);
        super.open();
        this.selectedIndex = 0;
        this.listContainer.y = 0;
        this.activeCategory = 'all';
        this._updateTabHighlight();
        this.refreshList();
        this.updateSelection();
    }

    // 表示対象のクエストを組み立てる:
    //  - turnin: 達成済みで報告待ち（優先的に上に出す）
    //  - active: 受注中で進行中
    //  - available: まだ受注していない、QUESTS内の全クエスト
    refreshList() {
        if (!this.listContainer?.active) return;
        this.scene.tweens.killTweensOf(this.listContainer);
        this.listContainer.removeAll(true);
        this.rows = [];

        const qm = this.scene.questManager;
        const turnin = [];
        const active = [];
        const available = [];

        Object.keys(QUESTS).forEach(id => {
            const def = QUESTS[id];
            // 報告済みは一覧から消す。ただしリピートクエストは finished にならないので常に表示対象
            if (qm.isFinished(id)) return;
            // まだ解放されていないマップのクエストは、掲示板にも出さない（前のマップのクリアクエストを全て達成すると出る）
            if (!qm.isStarted(id) && !qm.canStart(id)) return;
            // カテゴリフィルター
            if (this.activeCategory !== 'all' && (def.category || 'sub') !== this.activeCategory) return;
            if (qm.isCompleted(id)) {
                turnin.push({ id, def });
            } else if (qm.isStarted(id)) {
                active.push({ id, def });
            } else {
                available.push({ id, def });
            }
        });

        const rowsToRender = [...turnin.map(q => ({ ...q, mode: 'turnin' })),
         ...active.map(q => ({ ...q, mode: 'active' })),
         ...available.map(q => ({ ...q, mode: 'available' }))];

        if (rowsToRender.length === 0) {
            const emptyText = this.scene.add.text(0, -30, '該当するクエストはありません', {
                fontSize: '13px', fontFamily: UI_FONT, color: '#888888'
            }).setOrigin(0.5);
            this.listContainer.add(emptyText);
            return;
        }

        rowsToRender.forEach((row, index) => this.addRow(row, index));
    }

    addRow({ id, def, mode }, index) {
        const y = -110 + index * 80;
        const box = this.scene.add.container(0, y);

        const boxBg = this.scene.add.graphics();
        this.drawBox(boxBg, 0x0f3460, 0.5, 0x4a90e2, 0.3);
        box.add(boxBg);

        const modeLabel = { turnin: '【報告可】', active: '【進行中】', available: '【受注可】' }[mode];
        const modeColor = { turnin: '#ffd700', active: '#66ccff', available: '#ffffff' }[mode];

        const q = this.scene.questManager.quests[id];
        const repeatCount = (q?.completedCount || 0);
        const repeatTag = def.repeatable && repeatCount > 0 ? ` ×${repeatCount}` : '';
        const repeatIcon = def.repeatable ? ' ♻' : '';
        const cat = QUEST_CATEGORIES[def.category] || QUEST_CATEGORIES.sub;
        const catBadge = `[${cat.icon}${cat.label}]`;

        const title = this.scene.add.text(-270, -22, `${modeLabel} ${catBadge}${repeatIcon} ${def.title}${repeatTag}`, {
            fontSize: '12px', fontFamily: UI_FONT, color: modeColor
        }).setOrigin(0, 0.5);
        box.add(title);

        const desc = this.scene.add.text(-270, 2, def.description, {
            fontSize: '11px', fontFamily: UI_FONT, color: '#8fd3ff',
            wordWrap: { width: 400 }
        }).setOrigin(0, 0.5);
        box.add(desc);

        let progressStr = '';
        if (mode === 'active') {
            const q = this.scene.questManager.quests[id];
            progressStr = `進捗 ${q.progress}/${q.required}`;
        } else if (mode === 'turnin') {
            progressStr = '達成！';
        }
        const skillTag = def.reward?.skill ? ' + ✨ユニークスキル' : '';
        const rewardStr = `報酬: EXP${def.reward?.exp || 0} / ${def.reward?.gold || 0}G${def.reward?.item ? ' + アイテム' : ''}${skillTag}`;

        const info = this.scene.add.text(260, -10, progressStr, {
            fontSize: '11px', fontFamily: UI_FONT, color: '#ffff00'
        }).setOrigin(1, 0.5);
        box.add(info);

        const reward = this.scene.add.text(260, 14, rewardStr, {
            fontSize: '11px', fontFamily: UI_FONT, color: '#aaaaaa'
        }).setOrigin(1, 0.5);
        box.add(reward);

        box.setSize(560, 70);
        box.setInteractive({ useHandCursor: true });
        box.on('pointerdown', pointer => {
            if (this.scene.isMobile && pointer.wasTouch) {
                this._pendingBoardTap = index;
                this._boardTouchDrag = {
                    id: pointer.id, startY: pointer.y, startListY: this.listContainer.y, moved: false
                };
                return;
            }
            this.selectedIndex = index;
            this.updateSelection();
            this.activateSelected();
        });

        this.listContainer.add(box);
        this.rows.push({ id, def, mode, box, bgGfx: boxBg });
    }

    drawBox(gfx, bgColor, bgAlpha, strokeColor, strokeAlpha) {
        gfx.clear();
        gfx.fillStyle(bgColor, bgAlpha);
        gfx.fillRoundedRect(-280, -35, 560, 70, 10);
        gfx.lineStyle(2, strokeColor, strokeAlpha);
        gfx.strokeRoundedRect(-280, -35, 560, 70, 10);
    }

    updateSelection() {
        if (!this.listContainer?.active) return;
        this.rows.forEach((row, index) => {
            if (index === this.selectedIndex) {
                this.drawBox(row.bgGfx, 0x4a90e2, 0.4, 0xffffff, 1);
                const targetY = -(Math.max(0, index - 2) * 80);
                this.scene.tweens.add({ targets: this.listContainer, y: targetY, duration: 150, ease: 'Power2' });
            } else {
                this.drawBox(row.bgGfx, 0x0f3460, 0.5, 0x4a90e2, 0.3);
            }
        });
    }

    activateSelected() {
        const row = this.rows[this.selectedIndex];
        if (!row) return;
        const qm = this.scene.questManager;

        if (row.mode === 'available') {
            qm.startQuest(row.id);
            if (this.scene.notificationUI) this.scene.notificationUI.show(`クエスト「${row.def.title}」を受注した！`, 'success');
        } else if (row.mode === 'turnin') {
            qm.finishQuest(row.id);
            if (this.scene.notificationUI) this.scene.notificationUI.show(`クエスト「${row.def.title}」を報告した！`, 'success');
        } else {
            return; // 進行中クエストは一覧確認のみ
        }

        this.refreshList();
        this.selectedIndex = Math.min(this.selectedIndex, Math.max(0, this.rows.length - 1));
        this.updateSelection();
    }

    destroy() {
        if (this.keyHandler && this.scene?.input?.keyboard) {
            this.scene.input.keyboard.off('keydown', this.keyHandler);
        }
        this.keyHandler = null;
        if (this.wheelHandler && this.scene?.input) {
            this.scene.input.off('wheel', this.wheelHandler);
        }
        if (this.scene?.input) {
            this.scene.input.off('pointermove', this._boardTouchMove);
            this.scene.input.off('pointerup', this._boardTouchUp);
            this.scene.input.off('pointerupoutside', this._boardTouchUp);
        }
        this.wheelHandler = null;
        if (this.listContainer && this.scene?.tweens) this.scene.tweens.killTweensOf(this.listContainer);
        if (this.listContainer?.clearMask) this.listContainer.clearMask(true);
        if (this.maskShape?.active) this.maskShape.destroy();
        this.maskShape = null;
        this.rows = [];
        this.tabObjects = [];
        super.destroy();
        this.container = null;
        this.overlay = null;
        this.listContainer = null;
    }
}
