import { UI_FONT } from '../fontConfig.js';
import { JOBS } from '../data/jobs.js';
import { ITEMS } from '../data/items.js';
import { RESET_CONFIG, TOTAL_SKILL_SLOTS } from '../gameConstants.js';
import BaseWindowUI from './BaseWindowUI.js';

const SLOTS = ['weapon', 'armor', 'relic'];
const HUBS = new Set(['city', 'guild1f', 'guild2f', 'desert_city', 'port_city', 'snow_city']);
const clone = value => JSON.parse(JSON.stringify(value ?? null));

export default class BuildPresetUI extends BaseWindowUI {
    constructor(scene) {
        super(scene, { title: '🧩 ビルドプリセット', width: 740, height: 540, fullScreen: true,
            depth: 120000, themeColor: 0x8770d8, titleStroke: 0x6048ad });
    }

    createUI() {
        if (this.container) return;
        this.createWindow();
        const { height: h } = this.config;
        this.hint = this.scene.add.text(0, -h / 2 + 62,
            '拠点で現在の職業・ステータス・装備・スキル枠を3つまで保存できます。',
            { fontFamily: UI_FONT, fontSize: '14px', color: '#d8d1ff', align: 'center', wordWrap: { width: 660 } }).setOrigin(0.5);
        this.container.add(this.hint);
        this.rows = [];
        for (let i = 0; i < 3; i++) {
            const y = -h / 2 + 145 + i * 115;
            const bg = this.scene.add.rectangle(0, y + 23, 660, 94, 0x202033).setStrokeStyle(1, 0x8770d8);
            const label = this.scene.add.text(-310, y - 5, '', { fontFamily: UI_FONT, fontSize: '14px', color: '#fff' });
            const save = this._button(-160, y + 48, '現在を保存', () => this.savePreset(i));
            const apply = this._button(20, y + 48, '切り替え', () => this.applyPreset(i));
            const clear = this._button(230, y + 48, '削除', () => this.clearPreset(i));
            this.container.add([bg, label]);
            this.rows.push({ label, save, apply, clear });
        }
        this.refresh();
    }

    _button(x, y, text, action) {
        const bg = this.scene.add.rectangle(x, y, 138, 34, 0x342d55).setStrokeStyle(1, 0xa99bea)
            .setInteractive({ useHandCursor: true });
        const label = this.scene.add.text(x, y, text, { fontFamily: UI_FONT, fontSize: '13px', color: '#fff' }).setOrigin(0.5);
        bg.on('pointerdown', action);
        this.container.add([bg, label]);
        return { bg, label };
    }

    _presets() {
        const player = this.scene.player;
        if (!Array.isArray(player.stats.buildPresets)) player.stats.buildPresets = [null, null, null];
        player.stats.buildPresets = [...player.stats.buildPresets.slice(0, 3), null, null, null].slice(0, 3);
        return player.stats.buildPresets;
    }

    refresh() {
        if (!this.rows || !this.scene.player?.stats) return;
        const presets = this._presets();
        this.rows.forEach((row, index) => {
            const preset = presets[index];
            row.label.setText(preset
                ? `保存 ${index + 1}: ${preset.name || `ビルド${index + 1}`}　｜　${JOBS[preset.job]?.name || preset.job}　Lv.${preset.level}\n装備: ${SLOTS.map(slot => ITEMS[preset.equipment?.[slot]]?.name || 'なし').join(' / ')}\nスキル: ${(preset.activeSkills || []).filter(Boolean).length}枠`
                : `保存 ${index + 1}: 空きスロット`);
            row.apply.bg.setAlpha(preset ? 1 : 0.4);
            row.clear.bg.setAlpha(preset ? 1 : 0.4);
        });
    }

    savePreset(index) {
        const p = this.scene.player;
        if (!this._canManage()) return;
        if (this._presets()[index] && typeof globalThis.confirm === 'function'
            && !globalThis.confirm(`ビルド${index + 1}を現在の構成で上書きしますか？`)) return;
        const s = p.stats;
        this._presets()[index] = {
            version: 1, name: `ビルド${index + 1}`, job: s.job, level: s.level,
            allocatedStats: clone(s.allocatedStats),
            equipment: clone(s.equipment), equipmentUid: clone(s.equipmentUid),
            equipmentOptions: clone(s.equipmentOptions), activeSkills: clone(s.activeSkills),
            unlockedSkills: clone(s.unlockedSkills), skillLevels: clone(s.skillLevels),
        };
        p.saveStats();
        this._message(`ビルド${index + 1}を保存しました。`);
        this.refresh();
    }

    applyPreset(index) {
        const p = this.scene.player;
        const preset = this._presets()[index];
        if (!preset) return this._message('保存されたビルドがありません。');
        if (!this._canManage()) return;
        if (typeof globalThis.confirm === 'function'
            && !globalThis.confirm(`「${preset.name || `ビルド${index + 1}`}」に切り替えますか？`)) return;
        if (!JOBS[preset.job] || (JOBS[preset.job].reqLevel && p.stats.level < JOBS[preset.job].reqLevel)) {
            return this._message('この職業に必要な条件を満たしていません。');
        }
        for (const slot of SLOTS) {
            const id = preset.equipment?.[slot];
            if (!id) continue;
            const item = ITEMS[id];
            const expectedType = slot === 'relic' ? 'accessory' : slot;
            if (!item || item.type !== expectedType) return this._message(`装備データが不正です: ${id}`);
            const uid = preset.equipmentUid?.[slot];
            const present = uid
                ? p.stats.equipmentUid?.[slot] === uid || p.stats.inventory.some(entry => entry?.uid === uid && entry.id === id)
                : p.stats.equipment?.[slot] === id || p.stats.inventory.some(entry => (typeof entry === 'string' ? entry : entry?.id) === id);
            if (!present) return this._message(`必要な装備「${item.name || id}」が手元にありません。`);
            if (slot === 'weapon' && item.weaponClass && !p.canEquipWeapon(item.weaponClass)) {
                return this._message(`現在の職業では「${item.name || id}」を装備できません。`);
            }
        }
        const unlocked = new Set(preset.unlockedSkills || []);
        const activeSkills = Array.isArray(preset.activeSkills) ? preset.activeSkills.slice(0, TOTAL_SKILL_SLOTS) : [];
        if (activeSkills.some(id => id && !unlocked.has(id))) return this._message('スキル構成に未習得スキルが含まれています。');

        if (p.stats.job !== preset.job) p.setJob(preset.job);
        p.stats.unlockedSkills = [...unlocked];
        p.stats.skillLevels = clone(preset.skillLevels || {});
        p.stats.activeSkills = [...activeSkills, ...new Array(Math.max(0, TOTAL_SKILL_SLOTS - activeSkills.length)).fill(null)];
        const oldAllocation = p.stats.allocatedStats || {};
        const nextAllocation = preset.allocatedStats || {};
        for (const key of RESET_CONFIG.STAT_KEYS) {
            p.stats[key] = Math.max(1, (Number(p.stats[key]) || 0) - (Number(oldAllocation[key]) || 0) + (Number(nextAllocation[key]) || 0));
        }
        p.stats.allocatedStats = clone(nextAllocation);
        for (const slot of SLOTS) {
            const id = preset.equipment?.[slot];
            if (!id) {
                p.stats.equipment[slot] = null;
                p.stats.equipmentUid[slot] = null;
                p.stats.equipmentOptions[slot] = null;
            } else {
                const uid = preset.equipmentUid?.[slot];
                const result = p.equipItem(id, uid || { options: preset.equipmentOptions?.[slot] });
                if (result === false) return this._message(`装備を切り替えられませんでした: ${ITEMS[id]?.name || id}`);
                if (preset.equipmentOptions?.[slot]) p.stats.equipmentOptions[slot] = clone(preset.equipmentOptions[slot]);
            }
        }
        p.applyEquipmentStats();
        p.skillCooldowns = {};
        p.saveStats();
        this._message(`ビルド${index + 1}に切り替えました。`);
        this.refresh();
    }

    clearPreset(index) {
        if (!this._canManage()) return;
        this._presets()[index] = null;
        this.scene.player.saveStats();
        this.refresh();
    }

    _canManage() {
        const map = this.scene.currentMapKey;
        if (!HUBS.has(map)) { this._message('ビルド変更は街やギルドなどの拠点で行えます。'); return false; }
        return true;
    }

    _message(text) { this.scene.notificationUI?.show(text, 'info'); }
    open() { if (!this.container) this.createUI(); super.open(); this.refresh(); }
}
