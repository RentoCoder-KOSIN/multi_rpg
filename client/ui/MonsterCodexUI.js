import { UI_FONT } from '../fontConfig.js';
import { ITEMS } from '../data/items.js';
import { ELEMENT_DEFS, WEAK_TO } from '../data/elements.js';
import { getAllEnemyStats } from '../data/enemyStats.js';
import BaseWindowUI from './BaseWindowUI.js';

const PAGE_SIZE = 8;

export default class MonsterCodexUI extends BaseWindowUI {
    constructor(scene) {
        super(scene, {
            title: '📚 モンスター図鑑', width: 820, height: 600,
            fullScreen: true, depth: 120000, themeColor: 0x65c9a5,
            titleStroke: 0x368b70,
        });
        this.page = 0;
        this.selectedType = null;
    }

    createUI() {
        if (this.container) return;
        this.createWindow();
        const w = this.config.width, h = this.config.height;
        this.summary = this.scene.add.text(0, -h / 2 + 72, '', {
            fontFamily: UI_FONT, fontSize: '15px', color: '#c9f5e7', align: 'center',
        }).setOrigin(0.5);
        this.container.add(this.summary);

        this.list = this.scene.add.container(-w * 0.24, -h / 2 + 115);
        this.container.add(this.list);
        this.detail = this.scene.add.text(w * 0.20, -h / 2 + 115, '', {
            fontFamily: UI_FONT, fontSize: '15px', color: '#ffffff',
            wordWrap: { width: w * 0.38, useAdvancedWrap: true }, lineSpacing: 8,
        }).setOrigin(0, 0);
        this.container.add(this.detail);

        this.pageLabel = this.scene.add.text(0, h / 2 - 50, '', {
            fontFamily: UI_FONT, fontSize: '14px', color: '#ffffff',
        }).setOrigin(0.5);
        this.container.add(this.pageLabel);
        this._makeButton(-100, h / 2 - 50, '◀ 前', () => { this.page = Math.max(0, this.page - 1); this.refresh(); });
        this._makeButton(100, h / 2 - 50, '次 ▶', () => {
            const total = Object.keys(getAllEnemyStats()).length;
            this.page = Math.min(Math.max(0, Math.ceil(total / PAGE_SIZE) - 1), this.page + 1);
            this.refresh();
        });
        this.refresh();
    }

    _makeButton(x, y, label, action) {
        const bg = this.scene.add.rectangle(x, y, 92, 34, 0x244b45).setStrokeStyle(1, 0x65c9a5)
            .setInteractive({ useHandCursor: true });
        const text = this.scene.add.text(x, y, label, { fontFamily: UI_FONT, fontSize: '14px', color: '#ffffff' }).setOrigin(0.5);
        bg.on('pointerdown', action);
        this.container.add([bg, text]);
    }

    refreshIfOpen() { if (this.isOpen) this.refresh(); }

    refresh() {
        if (!this.container || !this.scene.player?.stats) return;
        const all = Object.entries(getAllEnemyStats()).sort(([a], [b]) => a.localeCompare(b));
        const codex = this.scene.player.stats.monsterCodex || {};
        const found = all.filter(([id]) => codex[id]?.seen).length;
        const totalKills = Object.values(codex).reduce((sum, entry) => sum + (Number(entry?.kills) || 0), 0);
        this.summary.setText(`発見 ${found} / ${all.length}　｜　総討伐 ${totalKills}`);

        this.list.removeAll(true);
        const start = this.page * PAGE_SIZE;
        all.slice(start, start + PAGE_SIZE).forEach(([type, enemy], index) => {
            const record = codex[type];
            const known = !!record?.seen;
            const y = index * 48;
            const row = this.scene.add.rectangle(0, y, this.config.width * 0.43, 40, type === this.selectedType ? 0x315b53 : 0x202d38, 0.95)
                .setStrokeStyle(1, known ? 0x65c9a5 : 0x50555c).setInteractive({ useHandCursor: true });
            const label = known ? enemy.displayName : '？？？';
            const count = known ? `討伐 ${record.kills || 0}` : '未発見';
            const text = this.scene.add.text(-this.config.width * 0.20, y, `${label}　${count}`, {
                fontFamily: UI_FONT, fontSize: '14px', color: known ? '#ffffff' : '#9aa0a6',
            }).setOrigin(0, 0.5);
            row.on('pointerdown', () => { this.selectedType = type; this._showDetails(type, enemy, record); this.refresh(); });
            this.list.add([row, text]);
        });
        this.pageLabel.setText(`${this.page + 1} / ${Math.max(1, Math.ceil(all.length / PAGE_SIZE))}`);
        const selected = this.selectedType && all.find(([id]) => id === this.selectedType);
        if (selected) this._showDetails(selected[0], selected[1], codex[selected[0]]);
        else this.detail.setText('敵を選ぶと情報を表示します。\n\n未発見の敵の情報は探索で開放されます。');
    }

    _showDetails(type, enemy, record) {
        if (!record?.seen) {
            this.detail.setText('未発見\n\nフィールドで遭遇すると情報が開放されます。');
            return;
        }
        const element = enemy.element && ELEMENT_DEFS[enemy.element]
            ? `${ELEMENT_DEFS[enemy.element].icon} ${ELEMENT_DEFS[enemy.element].name}` : '無属性';
        const weaknesses = enemy.element ? (WEAK_TO[enemy.element] || []) : [];
        const weakText = weaknesses.length
            ? weaknesses.map(id => `${ELEMENT_DEFS[id]?.icon || ''}${ELEMENT_DEFS[id]?.name || id}`).join('、')
            : '特定の属性弱点なし';
        const drops = [...new Set(record.drops || [])].map(id => ITEMS[id]?.name || id);
        this.detail.setText([
            `${enemy.displayName}  (${type})`,
            `Lv. ${enemy.level}　分類: ${enemy.size === 'boss' ? 'ボス' : enemy.size}`,
            `属性: ${element}`,
            `弱点属性: ${weakText}`,
            `防御力: ${enemy.def || 0}`,
            `討伐数: ${record.kills || 0}`,
            `確認済みドロップ: ${drops.length ? drops.join('、') : 'まだ記録なし'}`,
            '',
            '討伐でドロップの記録が増えます。',
        ].join('\n'));
    }

    open() {
        if (!this.container) this.createUI();
        super.open();
        this.refresh();
    }
}
