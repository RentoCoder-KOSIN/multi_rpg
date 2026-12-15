import { UI_FONT } from '../fontConfig.js';
import { ITEMS } from '../data/items.js';
import BaseWindowUI from './BaseWindowUI.js';

const PAGE_SIZE = 9;
const EQUIPMENT_TYPES = ['weapon', 'armor', 'accessory'];
const TYPE_LABELS = { weapon: '武器', armor: '防具', accessory: 'アクセサリー' };

export default class EquipmentCodexUI extends BaseWindowUI {
    constructor(scene) {
        super(scene, { title: '📕 装備図鑑', width: 820, height: 600, fullScreen: true,
            depth: 120000, themeColor: 0xd5a85b, titleStroke: 0x986b2b });
        this.page = 0;
        this.type = 'weapon';
        this.selectedId = null;
    }

    createUI() {
        if (this.container) return;
        this.createWindow();
        const { width: w, height: h } = this.config;
        this.summary = this.scene.add.text(0, -h / 2 + 64, '', {
            fontFamily: UI_FONT, fontSize: '15px', color: '#ffe8b8', align: 'center',
        }).setOrigin(0.5);
        this.container.add(this.summary);
        this.tabs = {};
        EQUIPMENT_TYPES.forEach((type, i) => {
            const x = -170 + i * 170;
            const button = this.scene.add.rectangle(x, -h / 2 + 100, 140, 32, 0x303040)
                .setInteractive({ useHandCursor: true });
            const label = this.scene.add.text(x, -h / 2 + 100, TYPE_LABELS[type], {
                fontFamily: UI_FONT, fontSize: '14px', color: '#ffffff',
            }).setOrigin(0.5);
            button.on('pointerdown', () => { this.type = type; this.page = 0; this.refresh(); });
            this.container.add([button, label]);
            this.tabs[type] = button;
        });
        this.list = this.scene.add.container(-w * 0.26, -h / 2 + 132);
        this.detail = this.scene.add.text(w * 0.16, -h / 2 + 132, '', {
            fontFamily: UI_FONT, fontSize: '15px', color: '#ffffff',
            wordWrap: { width: w * 0.43, useAdvancedWrap: true }, lineSpacing: 7,
        }).setOrigin(0, 0);
        this.pageLabel = this.scene.add.text(0, h / 2 - 44, '', {
            fontFamily: UI_FONT, fontSize: '14px', color: '#ffffff',
        }).setOrigin(0.5);
        this.container.add([this.list, this.detail, this.pageLabel]);
        this._button(-105, h / 2 - 44, '◀ 前', () => { this.page = Math.max(0, this.page - 1); this.refresh(); });
        this._button(105, h / 2 - 44, '次 ▶', () => {
            this.page = Math.min(this.maxPage(), this.page + 1); this.refresh();
        });
        this.refresh();
    }

    _button(x, y, label, action) {
        const bg = this.scene.add.rectangle(x, y, 90, 34, 0x46391f).setStrokeStyle(1, 0xd5a85b)
            .setInteractive({ useHandCursor: true });
        const text = this.scene.add.text(x, y, label, { fontFamily: UI_FONT, fontSize: '14px', color: '#fff' }).setOrigin(0.5);
        bg.on('pointerdown', action);
        this.container.add([bg, text]);
    }

    _items() {
        return Object.entries(ITEMS).filter(([, item]) => item && item.type === this.type)
            .sort((a, b) => (a[1].name || a[0]).localeCompare(b[1].name || b[0], 'ja'));
    }

    maxPage() { return Math.max(0, Math.ceil(this._items().length / PAGE_SIZE) - 1); }

    refreshIfOpen() { if (this.isOpen) this.refresh(); }

    refresh() {
        if (!this.list || !this.scene.player?.stats) return;
        this.list.removeAll(true);
        const entries = this._items();
        const history = this.scene.player.stats.equipmentCodex || {};
        const found = entries.filter(([id]) => history[id]).length;
        this.summary.setText(`発見済み ${found} / ${entries.length}　｜　全装備カテゴリの収集履歴`);
        EQUIPMENT_TYPES.forEach(type => this.tabs[type].setFillStyle(type === this.type ? 0x765a2b : 0x303040));
        const visible = entries.slice(this.page * PAGE_SIZE, (this.page + 1) * PAGE_SIZE);
        visible.forEach(([id, item], index) => {
            const discovered = !!history[id];
            const y = index * 43;
            const row = this.scene.add.rectangle(0, y + 14, 300, 38, discovered ? 0x28283b : 0x171722)
                .setStrokeStyle(1, discovered ? 0xd5a85b : 0x444455).setInteractive({ useHandCursor: true });
            const label = this.scene.add.text(-136, y + 14, discovered ? item.name : '？？？？', {
                fontFamily: UI_FONT, fontSize: '14px', color: discovered ? '#ffffff' : '#85858f',
            }).setOrigin(0, 0.5);
            row.on('pointerdown', () => { this.selectedId = id; this._showDetail(id, item, discovered); });
            this.list.add([row, label]);
        });
        this.pageLabel.setText(`${this.page + 1} / ${this.maxPage() + 1}`);
        if (this.selectedId) {
            const item = ITEMS[this.selectedId];
            this._showDetail(this.selectedId, item, !!history[this.selectedId]);
        } else this.detail.setText('装備を選択すると情報を表示します。\n敵のドロップや店、製作で装備を発見しましょう。');
    }

    _showDetail(id, item, discovered) {
        if (!discovered) { this.detail.setText('未発見\n\n入手すると装備名と性能が記録されます。'); return; }
        const stats = Object.entries(item.stats || {}).filter(([, value]) => typeof value === 'number')
            .map(([key, value]) => `${key}: ${value}`);
        const foundAt = this.scene.player.stats.equipmentCodex?.[id]?.discoveredAt;
        const date = Number.isFinite(foundAt) ? new Date(foundAt).toLocaleDateString() : '記録済み';
        this.detail.setText([
            item.name || id,
            `種別: ${TYPE_LABELS[item.type]}　レアリティ: ${item.rarity || '通常'}`,
            `発見日: ${date}`,
            '', item.description || '説明なし', '',
            stats.length ? `基本性能\n${stats.join('\n')}` : '特殊オプションは個体ごとに異なります。',
        ].join('\n'));
    }

    open() { if (!this.container) this.createUI(); super.open(); this.refresh(); }
}
