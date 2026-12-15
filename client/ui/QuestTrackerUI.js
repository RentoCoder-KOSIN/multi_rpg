import { UI_FONT } from '../fontConfig.js';
import { pinToScreen } from '../utils/screenFixed.js';
import { QUEST_UI_CONFIG } from '../gameConstants.js';
import { UI_LAYOUT } from './uiLayout.js';
import { getUILayout } from './UILayoutManager.js';
import { QUESTS, QUEST_CATEGORIES } from '../data/quests.js';
import { getSafeAreaInsets } from '../utils/safeArea.js';

const MAX_VISIBLE = QUEST_UI_CONFIG.TRACKER_MAX_VISIBLE; // 残りは「他N件」、詳細はクエストウィンドウで

const PANEL_WIDTH = UI_LAYOUT.quest.size.w; // expanded width
const TAB_WIDTH = 100;                      // collapsed width (a small tab stuck to the left edge)
const HEADER_HEIGHT = UI_LAYOUT.quest.size.h; // header-only height

export default class QuestTrackerUI {
    constructor(scene, questManager) {
        this.scene = scene;
        this.questManager = questManager;
        this.questItems = [];
        this.collapsed = !!scene.isMobile; // On mobile, keep the tracker as a compact tappable tab.
        this.mobile = !!scene.isMobile;
        const safe = getSafeAreaInsets(scene);
        this.panelWidth = this.mobile
            ? Math.min(260, Math.max(160, (scene.scale.gameSize || scene.scale).width - 20))
            : PANEL_WIDTH;
        this.lastQuests = [];

        // Position is managed by UILayoutManager (left edge, vertically centered).
        // The height changes with the quest count, so it is reported via setSize().
        this.layoutMgr = getUILayout(scene);
        this.container = scene.add.container(0, 0).setScrollFactor(0).setDepth(1000);
        pinToScreen(this.container);
        if (this.mobile) this.layoutMgr.define('quest', {
            anchor: 'top-left', margin: { x: 12 + safe.left, y: 104 + safe.top },
            size: { w: this.panelWidth, h: HEADER_HEIGHT }
        });
        this.layoutMgr.register('quest', this.container);
        if (this.mobile) {
            this.onMobileResize = () => {
                const safeInsets = getSafeAreaInsets(this.scene);
                this.layoutMgr.define('quest', {
                    anchor: 'top-left', margin: { x: 12 + safeInsets.left, y: 104 + safeInsets.top },
                    size: { w: this.panelWidth, h: HEADER_HEIGHT }
                });
            };
            scene.scale.on('resize', this.onMobileResize);
            scene.events.once('shutdown', () => scene.scale.off('resize', this.onMobileResize));
        }

        // 背景パネル (ガラス効果)
        this.bgGfx = scene.add.graphics();
        this.container.add(this.bgGfx);

        // タイトル
        this.title = scene.add.text(15, 12, '📜 QUESTS', {
            fontSize: '14px',
            color: '#ffffff',
            fontFamily: UI_FONT,
            stroke: '#000000',
            strokeThickness: 3
        });
        this.container.add(this.title);

        // ヘッダー全体をクリックすると折りたたみ/展開
        this.toggleIcon = scene.add.text(this.panelWidth - 20, 12, '◀', {
            fontSize: '12px', color: '#ffffff', fontFamily: 'Arial'
        }).setOrigin(1, 0);
        this.container.add(this.toggleIcon);
        const headerHit = scene.add.rectangle(0, 0, this.panelWidth, 35, 0x000000, 0)
            .setOrigin(0).setInteractive({ useHandCursor: true });
        this.headerHit = headerHit;
        headerHit.on('pointerdown', (pointer, x, y, event) => {
            if (event) event.stopPropagation();
            this.collapsed = !this.collapsed;
            this.update(this.lastQuests);
            this.scene.events.emit('mobile-quest-toggle', !this.collapsed);
        });
        this.container.add(headerHit);

        this.questContainer = scene.add.container(0, 40);
        this.container.add(this.questContainer);

        questManager.onUpdate(quests => {
            if (!this.container || !this.container.active) return; // 破棄済みなら何もしない
            this.update(quests);
        }, scene);

        this.update(questManager.getActiveQuests());
    }

    // Collapsed = narrow tab, expanded = full panel. Only the width changes (horizontal collapse).
    applyWidth(width) {
        this.toggleIcon.setX(width - 20);
        // Keep the clickable header area in sync with the visible width
        this.headerHit.setSize(width, 35);
        if (this.headerHit.input && this.headerHit.input.hitArea) {
            this.headerHit.input.hitArea.width = width;
            this.headerHit.input.hitArea.height = 35;
        }
    }

    drawBackground(width, height) {
        this.layoutMgr.setSize('quest', width, height); // re-centers the panel vertically
        this.bgGfx.clear();
        this.bgGfx.fillStyle(0x1a1a2e, 0.85);
        this.bgGfx.fillRoundedRect(0, 0, width, height, 12);
        this.bgGfx.lineStyle(2, 0x4a90e2, 0.8);
        this.bgGfx.strokeRoundedRect(0, 0, width, height, 12);

        // ヘッダー線
        this.bgGfx.lineStyle(2, 0x4a90e2, 0.3);
        this.bgGfx.lineBetween(10, 35, width - 10, 35);
    }

    update(quests) {
        this.lastQuests = quests || [];

        // 全要素を一括削除
        if (this.questContainer && this.questContainer.active) {
            this.questContainer.removeAll(true);
        }

        // 個別の参照リストもクリア
        this.questItems = [];

        const total = this.lastQuests.length;
        this.toggleIcon.setText(this.collapsed ? '▶' : '◀');

        // Collapsed: small tab with the quest count only
        if (this.collapsed) {
            this.title.setText(`📜${total}`);
            this.applyWidth(TAB_WIDTH);
            this.drawBackground(TAB_WIDTH, HEADER_HEIGHT);
            return;
        }

        // クエストなし時はヘッダーのみコンパクトに表示して画面中央を邪魔しない
        if (!total) {
            const emptyWidth = 130;
            this.title.setText('📜 QUESTS');
            this.applyWidth(emptyWidth);
            this.drawBackground(emptyWidth, HEADER_HEIGHT);
            return;
        }

        this.title.setText(`📜 QUESTS (${total})`);
        this.applyWidth(this.panelWidth);

        // 達成済み(報告待ち)を先頭に、最大MAX_VISIBLE件だけ表示
        const sorted = [...this.lastQuests].sort(
            (a, b) => (b.status === 'completed') - (a.status === 'completed'));
        const shown = sorted.slice(0, MAX_VISIBLE);

        let yOffset = 0;
        shown.forEach((q) => {
            const questItem = this.createQuestItem(q, yOffset);
            this.questItems.push(questItem);
            this.questContainer.add(questItem.container);
            yOffset += questItem.height + 10;
        });

        const hidden = total - shown.length;
        if (hidden > 0) {
            const more = this.scene.add.text(140, yOffset - 2, `他${hidden}件… [Q]で一覧`, {
                fontSize: '11px', color: '#aaaaaa', fontFamily: UI_FONT
            }).setOrigin(0.5, 0);
            this.questContainer.add(more);
            yOffset += 20;
        }

        this.drawBackground(this.panelWidth, Math.max(HEADER_HEIGHT, yOffset + 50));
    }

    createQuestItem(quest, yOffset) {
        const container = this.scene.add.container(10, yOffset);
        const width = this.panelWidth - 20;
        const height = 55;

        const isCompleted = quest.status === 'completed';
        const accentColor = isCompleted ? 0x00ffcc : 0x4a90e2;

        // 背景
        const bg = this.scene.add.graphics();
        bg.fillStyle(0x000000, 0.3);
        bg.fillRoundedRect(0, 0, width, height, 8);
        bg.lineStyle(1, accentColor, 0.3);
        bg.strokeRoundedRect(0, 0, width, height, 8);
        container.add(bg);

        // アイコン (絵文字)
        const icon = this.scene.add.text(10, 10, isCompleted ? '✅' : '🎯', { fontSize: '14px' });
        container.add(icon);

        const def = QUESTS[quest.id];
        const cat = def?.category && QUEST_CATEGORIES[def.category] ? QUEST_CATEGORIES[def.category] : null;
        const catIcon = cat ? `${cat.icon} ` : '';

        // タイトル
        const title = this.scene.add.text(32, 12, `${catIcon}${quest.title}`, {
            fontSize: '11px',
            color: isCompleted ? '#00ffcc' : '#ffffff',
            fontFamily: UI_FONT
        });
        container.add(title);

        // プログレスバー背景
        const progressBg = this.scene.add.rectangle(10, 32, width - 20, 6, 0x222222).setOrigin(0, 0);
        container.add(progressBg);

        // プログレスバー
        const progressRatio = Math.min(quest.progress / quest.required, 1);
        const progressBar = this.scene.add.rectangle(10, 32, (width - 20) * progressRatio, 6, accentColor).setOrigin(0, 0);
        container.add(progressBar);

        // 数値テキスト
        const progressText = this.scene.add.text(width - 12, 42, `${quest.progress}/${quest.required}`, {
            fontSize: '11px',
            color: '#aaaaaa',
            fontFamily: UI_FONT
        }).setOrigin(1, 0);
        container.add(progressText);

        if (isCompleted) {
            this.scene.tweens.add({
                targets: container,
                alpha: { from: 0.7, to: 1 },
                duration: 800,
                yoyo: true,
                repeat: -1
            });
        }

        return { container, height };
    }

    removeQuest(id) {
        if (this.questManager.quests[id]) {
            delete this.questManager.quests[id];
            if (this.container && this.container.active) {
                this.update(this.questManager.getActiveQuests());
            }
        }
    }
}

