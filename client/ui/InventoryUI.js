import { UI_FONT } from '../fontConfig.js';
import { ITEMS } from "../data/items.js";
import { SEED_CONFIG } from "../gameConstants.js";
import BaseWindowUI from "./BaseWindowUI.js";
import { entryId, entryCount, removableCount, removeFromInventory } from "../utils/inventoryOps.js";

// weaponClass ごとのアイコンマッピング
const WEAPON_CLASS_ICONS = {
    dagger: '🗡️',
    oneHandSword: '⚔️',
    twoHandSword: '🗡️',
    dualSword: '🗡️',
    katana: '⚔️',
    axe: '🪓',
    bow: '🏹',
    staff: '🪄',
    spear: '🔱',
    // デフォルト武器
    default: '⚔️'
};

// アイテムの type ごとのアイコンマッピング
const ITEM_TYPE_ICONS = {
    weapon: '⚔️',
    armor: '🛡️',
    helmet: '⛑️',
    gloves: '🧤',
    boots: '👢',
    accessory: '💍',
    relic: '💎',
    consumable: '🧪',
    material: '📦',
    default: '📦'
};

/**
 * アイテムに対応するアイコン絵文字を返す。
 * weaponClass が設定されていればそれを優先し、なければ type で決定する。
 * @param {object|null} item
 * @returns {string} 絵文字
 */
function getItemIcon(item) {
    if (!item) return '📦';
    if (item.weaponClass && WEAPON_CLASS_ICONS[item.weaponClass]) {
        return WEAPON_CLASS_ICONS[item.weaponClass];
    }
    return ITEM_TYPE_ICONS[item.type] || '📦';
}

function getGearValues(item, options, player) {
    if (!item) return {};
    const s = item.stats || {};
    const power = player.getEquipmentPowerMultiplier?.(item) ?? 1;
    const isMagical = player.stats.job && ['mage', 'summoner', 'priest'].includes(player.stats.job);
    const values = {
        attack: Math.round((item.atk ?? (isMagical ? (item.matk ?? s.matk ?? s.attack) : s.attack) ?? 0) * power),
        defense: Math.round((item.def ?? s.defense ?? 0) * power),
        hp: Math.round((item.maxHp ?? s.maxHp ?? s.hp ?? 0) * power),
        mp: Math.round((item.maxMp ?? s.maxMp ?? 0) * power),
        crit: (s.critChance || item.critChance || 0) * power,
        dodge: (s.dodgeChance || item.dodgeChance || 0) * power,
        speed: (s.speedBonus || item.speedBonus || s.speed || 0) * power,
        lifesteal: (s.lifesteal || item.lifesteal || 0) * power,
        cooldown: 0,
    };
    for (const op of options?.options || []) {
        if (op.id === 'atk_pct') values.attack *= 1 + op.value / 100;
        else if (op.id === 'def_pct') values.defense *= 1 + op.value / 100;
        else if (op.id === 'crit_chance') values.crit += op.value / 100;
        else if (op.id === 'max_hp') values.hp += op.value;
        else if (op.id === 'max_mp') values.mp += op.value;
        else if (op.id === 'speed_bonus') values.speed += op.value;
        else if (op.id === 'lifesteal') values.lifesteal += op.value / 100;
        else if (op.id === 'cooldown_reduction') values.cooldown += op.value;
    }
    return values;
}

function formatEquipmentComparison(player, item, candidateOptions) {
    if (!['weapon', 'armor', 'accessory'].includes(item.type)) return '';
    const slotKey = item.type === 'accessory' ? 'relic' : item.type;
    const currentId = player.stats.equipment?.[slotKey];
    const currentItem = currentId ? ITEMS[currentId] : null;
    const currentUid = player.stats.equipmentUid?.[slotKey];
    const currentOptions = (currentUid && player.stats.equipmentOptions?.[currentUid])
        || player.stats.equipmentOptions?.[slotKey];
    const before = getGearValues(currentItem, currentOptions, player);
    const after = getGearValues(item, candidateOptions, player);
    const rows = [
        ['攻撃力', 'attack', ''], ['防御力', 'defense', ''], ['最大HP', 'hp', ''],
        ['最大MP', 'mp', ''], ['会心率', 'crit', '%', true], ['回避率', 'dodge', '%', true],
        ['移動速度', 'speed', ''], ['HP吸収', 'lifesteal', '%', true], ['CT短縮OP', 'cooldown', '%'],
    ];
    const lines = rows.map(([label, key, unit, rate]) => {
        const delta = (after[key] || 0) - (before[key] || 0);
        if (!delta) return null;
        const amount = rate ? `${(delta * 100).toFixed(1)}${unit}` : `${Math.round(delta)}${unit}`;
        return `${label} ${delta > 0 ? '+' : ''}${amount}`;
    }).filter(Boolean);
    return `\n\n【現在装備との差】\n${lines.length ? lines.join('\n') : '主要ステータスに変化なし'}`;
}

export default class InventoryUI extends BaseWindowUI {
    constructor(scene) {
        super(scene, {
            title: '🎒 INVENTORY',
            width: 620,
            height: 480,
            fullScreen: true,
            depth: 110000,
            titleStroke: 0xe94560
        });

        this.selectedIndex = 0;
        this.inventory = [];
        this.slots = [];

        // 追加のセットアップは createWindow 内で行う
    }

    createUI() {
        if (this.container) return;
        this.createWindow();

        const panelWidth = this.config.width;
        const panelHeight = this.config.height;

        // 下部詳細パネル (個別要素)
        const detailBg = this.scene.add.graphics();
        detailBg.fillStyle(0x000000, 0.4);
        detailBg.fillRoundedRect(-panelWidth / 2 + 20, panelHeight / 2 - 85, panelWidth - 40, 70, 10);
        this.container.add(detailBg);

        this.detailText = this.scene.add.text(0, panelHeight / 2 - 50, '十字キーで選択、Enterで装備/使用（Shift+Enterでまとめて使用）\nUで個数を指定して使用、Deleteで捨てる（売るのはショップで）', {
            fontSize: '11px', fontFamily: UI_FONT, color: '#e0e0e0',
            wordWrap: { width: panelWidth - 60 }, align: 'center'
        }).setOrigin(0.5);
        this.container.add(this.detailText);

        // 個数指定で使うボタン
        this.useManyBtn = this.scene.add.text(panelWidth / 2 - 72, panelHeight / 2 - 25, '🔢', { fontSize: '24px' })
            .setOrigin(0.5)
            .setInteractive({ useHandCursor: true });
        this.useManyBtn.on('pointerdown', (p, lx, ly, e) => {
            if (e) e.stopPropagation();
            this.handleUseMany();
        });
        this.container.add(this.useManyBtn);

        // 装備名変更ボタン (選択中装備を改名)
        this.renameBtn = this.scene.add.text(panelWidth / 2 - 110, panelHeight / 2 - 25, '✏️', { fontSize: '22px' })
            .setOrigin(0.5)
            .setInteractive({ useHandCursor: true });
        this.renameBtn.on('pointerdown', (p, lx, ly, e) => {
            if (e) e.stopPropagation();
            this.handleItemRename();
        });
        this.container.add(this.renameBtn);

        // ゴミ箱ボタン
        this.trashBtn = this.scene.add.text(panelWidth / 2 - 40, panelHeight / 2 - 25, '🗑️', { fontSize: '24px' })
            .setOrigin(0.5)
            .setInteractive({ useHandCursor: true });
        this.trashBtn.on('pointerdown', (e) => {
            if (e) e.stopPropagation();
            this.handleItemDiscard();
        });
        this.container.add(this.trashBtn);

        // マスクエリア
        const { width: sceneWidth, height: sceneHeight } = this.scene.scale;
        const maskShape = this.scene.add.graphics();
        maskShape.setScrollFactor(0);
        maskShape.fillStyle(0xffffff);
        maskShape.fillRect(sceneWidth / 2 - panelWidth / 2 + 20, sceneHeight / 2 - 165, panelWidth - 40, 310);
        maskShape.setVisible(false);
        const mask = maskShape.createGeometryMask();

        this.listContainer = this.scene.add.container(0, 0);
        this.listContainer.setMask(mask);
        this.container.add(this.listContainer);

        // キーボード登録 (BaseWindowUI の Esc 以外)
        this.scene.input.keyboard.on('keydown', (event) => {
            if (this.scene.confirmDialog?.isBlocking()) return;
            // 個数ダイアログの操作中（と閉じた直後）は、そのキー入力をこちらで処理しない
            if (this.scene.quantityDialog?.isBlocking()) return;

            // Iキーは常に（閉じている時でも）反応するように
            if (event.code === 'KeyI') {
                if (!this.scene.shopUI?.isOpen) {
                    this.toggle();
                }
                return;
            }

            if (!this.isOpen || (this.scene.shopUI && this.scene.shopUI.isOpen)) return;

            const itemsPerRow = 5;
            if (event.code === 'ArrowRight') {
                this.selectedIndex = Math.min(this.inventory.length - 1, this.selectedIndex + 1);
            } else if (event.code === 'ArrowLeft') {
                this.selectedIndex = Math.max(0, this.selectedIndex - 1);
            } else if (event.code === 'ArrowDown') {
                if (this.selectedIndex + itemsPerRow < this.inventory.length) this.selectedIndex += itemsPerRow;
                else if (this.inventory.length > 0) this.selectedIndex = this.inventory.length - 1;
            } else if (event.code === 'ArrowUp') {
                if (this.selectedIndex - itemsPerRow >= 0) this.selectedIndex -= itemsPerRow;
            } else if (event.code === 'Enter') {
                if (this.inventory[this.selectedIndex]) {
                    // Shift+Enterで、その枠にあるアイテムをまとめて（所持数分）一気に使用する
                    this.handleItemClick(this.selectedIndex, event.shiftKey);
                }
            } else if (event.code === 'Delete' || event.code === 'Backspace') {
                this.handleItemDiscard();
            } else if (event.code === 'KeyU') {
                this.handleUseMany();
            }
            this.updateSelection();
        });

        // マウスホイールでの選択移動(1行分ずつ)
        this.scene.input.on('wheel', (pointer, gameObjects, deltaX, deltaY) => {
            if (this.scene.quantityDialog?.isBlocking()) return;
            if (!this.isOpen || (this.scene.shopUI && this.scene.shopUI.isOpen)) return;
            const itemsPerRow = 5;
            if (deltaY > 0) {
                if (this.selectedIndex + itemsPerRow < this.inventory.length) this.selectedIndex += itemsPerRow;
                else if (this.inventory.length > 0) this.selectedIndex = this.inventory.length - 1;
            } else if (deltaY < 0) {
                if (this.selectedIndex - itemsPerRow >= 0) this.selectedIndex -= itemsPerRow;
            }
            this.updateSelection();
        });

        this._inventoryTouchMove = pointer => {
            const drag = this._inventoryTouchDrag;
            if (!drag || drag.id !== pointer.id || !pointer.isDown) return;
            const delta = pointer.y - drag.startY;
            if (Math.abs(delta) > 6) drag.moved = true;
            if (!drag.moved) return;
            const scale = this.listContainer.scaleY || 1;
            const rows = Math.ceil(this.inventory.length / 5);
            const minY = Math.min(0, 145 - (-110 + Math.max(0, rows - 1) * 110 + 48) * scale);
            this.listContainer.y = Phaser.Math.Clamp(drag.startListY + delta, minY, 0);
        };
        this._inventoryTouchUp = pointer => {
            const drag = this._inventoryTouchDrag;
            if (!drag || drag.id !== pointer.id) return;
            this._inventoryTouchDrag = null;
            if (drag.moved) {
                this._skipInventoryTapUntil = Date.now() + 120;
                this._pendingInventoryTap = null;
                return;
            }
            const index = this._pendingInventoryTap;
            this._pendingInventoryTap = null;
            if (Number.isInteger(index)) {
                this.selectedIndex = index;
                this.updateSelection();
                this.handleItemClick(index, false);
            }
        };
        this.scene.input.on('pointermove', this._inventoryTouchMove);
        this.scene.input.on('pointerup', this._inventoryTouchUp);
        this.scene.input.on('pointerupoutside', this._inventoryTouchUp);
        this.scene.events.once('shutdown', () => {
            this.scene.input.off('pointermove', this._inventoryTouchMove);
            this.scene.input.off('pointerup', this._inventoryTouchUp);
            this.scene.input.off('pointerupoutside', this._inventoryTouchUp);
        });
    }

    open() {
        super.open();
        this.selectedIndex = 0;
        this.refreshList();
    }

    refreshList() {
        this.listContainer.removeAll(true);
        this.slots = [];
        if (!this.scene.player) return;

        this.inventory = this.scene.player.stats.inventory || [];
        const itemsPerRow = 5;
        const slotSize = 110;
        const startY = -110;

        if (this.inventory.length === 0) {
            const emptyText = this.scene.add.text(0, 0, 'アイテムがありません', {
                fontSize: '14px', fontFamily: UI_FONT, color: '#666666'
            }).setOrigin(0.5);
            this.listContainer.add(emptyText);
            return;
        }

        this.inventory.forEach((invItem, index) => {
            // 文字列の場合とオブジェクトの場合両方に対応
            const itemId = (typeof invItem === 'string') ? invItem : invItem.id;
            const count = (typeof invItem === 'string') ? 1 : (invItem.count || 1);

            const item = ITEMS[itemId];
            if (!item) return;

            const x = (index % itemsPerRow - (itemsPerRow / 2 - 0.5)) * slotSize;
            const y = startY + (Math.floor(index / itemsPerRow)) * slotSize;

            const slot = this.scene.add.container(x, y);

            // スロット背景（ランダムOPのレアリティ色を反映）
            const slotBg = this.scene.add.graphics();
            const optColorHex = invItem.options?.color ? parseInt(invItem.options.color.replace('#', '0x')) : 0x533483;
            this.drawSlot(slotBg, 0x0f3460, 0.4, optColorHex, invItem.options ? 0.8 : 0.3);

            // アイコン
            const itemIcon = this.scene.add.text(0, -10, this.getItemEmoji(item), { fontSize: '30px' }).setOrigin(0.5);

            // 名前（OPプレフィックス・レアリティ色を反映）
            const displayTitle = invItem.options?.prefix ? `${invItem.options.prefix}${item.name}` : item.name;
            const titleColor = invItem.options?.color || '#ffffff';
            const nameText = this.scene.add.text(0, 25, displayTitle.substring(0, 7), {
                fontSize: '11px', fontFamily: UI_FONT, color: titleColor
            }).setOrigin(0.5);

            // 個数表示 (スタック可能な場合)
            let countText = null;
            if (count > 1) {
                countText = this.scene.add.text(35, 35, `x${count}`, {
                    fontSize: '11px', fontFamily: UI_FONT, color: '#ffffff', stroke: '#000', strokeThickness: 2
                }).setOrigin(1, 1);
            }

            slot.add([slotBg, itemIcon, nameText]);
            if (countText) slot.add(countText);

            this.listContainer.add(slot);

            // インタラクティブ化 (タップ対応)
            slot.setSize(96, 96);
            slot.setInteractive({ useHandCursor: true });
            slot.on('pointerdown', (p, x, y, event) => {
                if (event) event.stopPropagation();
                if (this.scene.isMobile && p.wasTouch) {
                    if (Date.now() <= (this._skipInventoryTapUntil || 0)) return;
                    this._pendingInventoryTap = index;
                    this._inventoryTouchDrag = {
                        id: p.id, startY: p.y, startListY: this.listContainer.y, moved: false
                    };
                    return;
                }
                this.selectedIndex = index;
                this.updateSelection();
                // Shiftを押しながらクリックすると、そのアイテムを所持数分まとめて使用する
                this.handleItemClick(index, !!(event && event.shiftKey));
            });

            this.slots.push({ bg: slotBg, item: item, container: slot, id: itemId, invItem: invItem, optColorHex }); // invItemも保持
        });
        const width = (this.scene.scale.gameSize || this.scene.scale).width;
        this.listContainer.setScale(this.scene.isMobile ? Math.min(1, (width - 24) / 550) : 1);
        this.updateSelection();
    }

    drawSlot(gfx, bgColor, bgAlpha, strokeColor, strokeAlpha) {
        gfx.clear();
        gfx.fillStyle(bgColor, bgAlpha);
        gfx.fillRoundedRect(-48, -48, 96, 96, 12);
        gfx.lineStyle(2, strokeColor, strokeAlpha);
        gfx.strokeRoundedRect(-48, -48, 96, 96, 12);
    }

    getItemEmoji(item) {
        return getItemIcon(item);
    }

    updateSelection() {
        if (this.slots.length === 0) return;

        this.slots.forEach((slot, index) => {
            // 装備中判定（uidがあればuid比較、なければID比較）
            const eqUid = this.scene.player?.stats?.equipmentUid;
            const eq = this.scene.player?.stats?.equipment || {};
            let isEquipped = false;
            if (eqUid && slot.invItem?.uid) {
                isEquipped = eqUid.weapon === slot.invItem.uid || eqUid.armor === slot.invItem.uid || eqUid.relic === slot.invItem.uid;
            } else {
                isEquipped = eq.weapon === slot.item.id || eq.armor === slot.item.id || eq.relic === slot.item.id;
            }

            if (index === this.selectedIndex) {
                this.drawSlot(slot.bg, 0xe94560, 0.4, 0xffffff, 1);
                if (this.detailText) {
                    const typeStr = slot.item.type === 'weapon' ? '[武器]' : (slot.item.type === 'armor' ? '[防具]' : (slot.item.type === 'accessory' ? '[宝具]' : '[消耗品]'));
                    let reqText = '';
                    if (slot.item.lvlReq) {
                        const isOk = this.scene.player.stats.level >= slot.item.lvlReq;
                        const power = this.scene.player.getEquipmentPowerMultiplier?.(slot.item) ?? 1;
                        reqText = isOk ? `\n必要Lv: ${slot.item.lvlReq} ✔` : `\n必要Lv: ${slot.item.lvlReq}（装備可・性能${Math.round(power * 100)}%）`;
                    }

                    // ランダムOP表示
                    let optText = '';
                    const opts = slot.invItem?.options;
                    if (opts && Array.isArray(opts.options) && opts.options.length > 0) {
                        optText = `\n\n✨ 【${opts.rarityName}】追加OP:`;
                        opts.options.forEach(o => {
                            optText += `\n • ${o.name} +${o.value}${o.unit}`;
                        });
                    }

                    const displayName = opts?.prefix ? `${opts.prefix}${slot.item.name}` : slot.item.name;
                    const compareText = formatEquipmentComparison(this.scene.player, slot.item, opts);
                    this.detailText.setText(`${typeStr} ${displayName}${reqText}\n${slot.item.description}${optText}${compareText}`);
                }
                // スクロール追従
                const targetY = -(Math.max(0, Math.floor(index / 5) - 1)) * 110 * (this.listContainer.scaleY || 1);
                this.listContainer.y = targetY;
                slot.container.setScale(1.1);
            } else {
                const borderCol = isEquipped ? 0x00ff00 : (slot.optColorHex || 0x533483);
                const borderAlpha = isEquipped ? 1 : (slot.invItem?.options ? 0.8 : 0.3);
                this.drawSlot(slot.bg, 0x0f3460, 0.4, borderCol, borderAlpha);
                slot.container.setScale(1);
            }
        });
    }

    handleItemClick(index, useAll = false) {
        // indexを受け取るように変更
        if (typeof index !== 'number') return; // 安全策

        const invItem = this.inventory[index];
        if (!invItem) return;

        const itemId = (typeof invItem === 'string') ? invItem : invItem.id;
        const item = ITEMS[itemId];

        if (!item || !this.scene.player) return;

        if (item.type === 'weapon' || item.type === 'armor' || item.type === 'accessory') {
            // 装備品はまとめ使用の対象外（uid または options を渡して装備）
            this.scene.confirmDialog?.show({
                title: '装備の確認', message: `${item.name} を装備しますか？`, confirmLabel: '装備する',
                onConfirm: () => {
                    const current = this.scene.player?.stats.inventory[index];
                    if (!current || entryId(current) !== itemId) return;
                    this.scene.player.equipItem(itemId, current.uid || current.options);
                    this.refreshList();
                },
            });
        } else if (item.type === 'material') {
            // 属性の玉などの素材はここでは使用しない（街の鍛冶屋で使う）
            if (this.scene.notificationUI) {
                this.scene.notificationUI.show('街の鍛冶屋で装備に使用できます', 'info');
            }
        } else {
            if (item.stats?.resetStats || item.stats?.resetJob) {
                this.useItem(index, useAll);
                return;
            }
            const count = useAll ? entryCount(invItem) : 1;
            this.scene.confirmDialog?.show({
                title: 'アイテム使用の確認',
                message: `${item.name}${count > 1 ? ` × ${count}` : ''} を使いますか？`, confirmLabel: '使う',
                onConfirm: () => {
                    const current = this.scene.player?.stats.inventory[index];
                    if (!current || entryId(current) !== itemId) return;
                    this.useItem(index, useAll);
                    this.refreshList();
                    this.updateSelection();
                },
            });
        }
        if (item.type === 'material') this.refreshList();
    }

    useItem(index, useAll = false, useCountOverride = null) {
        const invItem = this.inventory[index];
        if (!invItem) return;

        const itemId = (typeof invItem === 'string') ? invItem : invItem.id;
        const item = ITEMS[itemId];
        const player = this.scene.player;

        if (!item || !player) return;

        // useAll=trueなら、その枠にスタックされている分をまとめて一気に消費する
        const stackCount = entryCount(invItem);
        const s = item.stats || {};

        // 制限解除の証: 一度使うとキャラクター単位で恒久的に有効。
        if (s.unlockEquipmentCapLevel) {
            const cap = s.unlockEquipmentCapLevel;
            if ((player.stats.equipmentCapLevel || 0) >= cap) {
                this.scene.notificationUI?.show(`必要Lv${cap}までの装備制限はすでに解除済みです`, 'info');
                return;
            }
            player.stats.equipmentCapLevel = cap;
            removeFromInventory(player, index, 1);
            player.applyEquipmentStats();
            player.saveStats();
            this.scene.notificationUI?.show(`装備制限を解除！ 必要Lv${cap}までの装備を本来の性能で扱えます`, 'success', 5000);
            this.refreshList();
            return;
        }

        // リセットの書は「まとめて使う」ことに意味が無いので、常に1個だけ使う。
        // 効果が無い状況（割り振りが無い・職業が無い）では、確認も消費もしない。
        if (s.resetStats || s.resetJob) {
            this.useResetBook(index, invItem, s);
            return;
        }

        // useCountOverride: 個数ダイアログで指定された個数。useAll=trueなら所持数ぶん全部
        let useCount = Math.max(1, Math.min(stackCount, useCountOverride ?? (useAll ? stackCount : 1)));

        // 「種」の永続強化には上限がある（無限に強くなるのを防ぐ。gameConstants.js の SEED_CONFIG）。
        // 上限までしか使わず、上限に達していたら消費もしない。
        if (s.attackBoost > 0 || s.defenseBoost > 0) {
            const roomAtk = s.attackBoost > 0
                ? Math.floor((SEED_CONFIG.MAX_BONUS_ATK - (player.stats.bonusAtk || 0)) / s.attackBoost) : Infinity;
            const roomDef = s.defenseBoost > 0
                ? Math.floor((SEED_CONFIG.MAX_BONUS_DEF - (player.stats.bonusDef || 0)) / s.defenseBoost) : Infinity;
            const room = Math.min(roomAtk, roomDef);
            if (room <= 0) {
                const which = roomAtk <= 0 ? `攻撃力(上限+${SEED_CONFIG.MAX_BONUS_ATK})` : `防御力(上限+${SEED_CONFIG.MAX_BONUS_DEF})`;
                if (this.scene.notificationUI) this.scene.notificationUI.show(`${which}は、これ以上アップしない！`, 'error');
                return;
            }
            useCount = Math.min(useCount, room);
        }

        const heal = ((item.heal || s.heal || 0) + Math.floor(player.stats.maxHp * (s.healPct || 0))) * useCount;
        if (heal > 0) {
            player.stats.hp = Math.min(player.stats.maxHp, player.stats.hp + heal);
            if (this.scene.notificationUI) this.scene.notificationUI.show(`HPが ${heal} 回復した！${useCount > 1 ? ` (x${useCount})` : ''}`, "success");
        }

        const healMp = ((item.healMp || s.healMp || 0) + Math.floor(player.stats.maxMp * (s.healMpPct || 0))) * useCount;
        if (healMp > 0) {
            player.stats.mp = Math.min(player.stats.maxMp, player.stats.mp + healMp);
            if (this.scene.notificationUI) this.scene.notificationUI.show(`MPが ${healMp} 回復した！${useCount > 1 ? ` (x${useCount})` : ''}`, "success");
        }

        // パーティ全員のHPを回復（回復の泉など）
        if (s.healAll > 0) {
            const healAllAmount = s.healAll * useCount;
            player.stats.hp = Math.min(player.stats.maxHp, player.stats.hp + healAllAmount);

            const netManager = this.scene.networkManager;
            if (netManager) {
                const myId = netManager.getPlayerId();
                const memberIds = netManager.partyData?.members?.map(m => m.id) || [];
                const otherPlayers = netManager.getOtherPlayers();
                memberIds.forEach(memberId => {
                    if (memberId === myId) return;
                    const remotePlayer = otherPlayers[memberId];
                    if (!remotePlayer || !remotePlayer.active) return;
                    netManager.healPlayer(memberId, healAllAmount);
                });
            }
            if (this.scene.notificationUI) this.scene.notificationUI.show(`パーティ全員のHPが ${healAllAmount} 回復した！${useCount > 1 ? ` (x${useCount})` : ''}`, "success");
        }

        // 永続ステータス上昇（攻撃力/防御力の種）
        if (s.attackBoost > 0) {
            const boost = s.attackBoost * useCount;
            player.stats.bonusAtk = (player.stats.bonusAtk || 0) + boost;
            if (this.scene.notificationUI) this.scene.notificationUI.show(`攻撃力が永久に+${boost}された！${useCount > 1 ? ` (x${useCount})` : ''}`, "warning");
        }
        if (s.defenseBoost > 0) {
            const boost = s.defenseBoost * useCount;
            player.stats.bonusDef = (player.stats.bonusDef || 0) + boost;
            if (this.scene.notificationUI) this.scene.notificationUI.show(`防御力が永久に+${boost}された！${useCount > 1 ? ` (x${useCount})` : ''}`, "warning");
        }
        if (s.attackBoost > 0 || s.defenseBoost > 0) {
            player.applyEquipmentStats();
        }

        // 蘇生アイテム: 死亡時に自動発動するチャージとして保持
        if (s.revive) {
            player.stats.reviveCharges = (player.stats.reviveCharges || 0) + useCount;
            if (this.scene.notificationUI) this.scene.notificationUI.show(`死亡時に自動で復活するお守りを手に入れた！${useCount > 1 ? ` (x${useCount})` : ''}`, "warning");
        }

        // 消費処理 (個数減算 or 削除)
        if (typeof invItem === 'object' && invItem.count > useCount) {
            invItem.count -= useCount;
        } else {
            player.stats.inventory.splice(index, 1);
            // インデックス調整
            if (this.selectedIndex >= player.stats.inventory.length) {
                this.selectedIndex = Math.max(0, player.stats.inventory.length - 1);
            }
        }

        player.saveStats();
        if (this.scene.playerStatsUI) this.scene.playerStatsUI.update();
    }

    // リセットの書（ステータス/職業）の使用
    useResetBook(index, invItem, s) {
        const player = this.scene.player;
        const notify = (msg, type = 'info') => this.scene.notificationUI?.show(msg, type);
        let message;
        if (s.resetStats) {
            const alloc = player.stats.allocatedStats || player.estimateAllocatedStats();
            const total = Object.values(alloc).reduce((a, b) => a + b, 0);
            if (total <= 0) {
                notify('割り振ったステータスポイントがありません', 'error');
                return;
            }
            message = `割り振った ${total} ポイントを全て返還します。よろしいですか？`;
        } else if (s.resetJob) {
            if (player.stats.job === 'none') {
                notify('すでに職業がありません。職業管理人で職業を選べます', 'error');
                return;
            }
            message = '職業を「なし」に戻します。習得スキルとJob EXPはリセットされます。よろしいですか？';
        }
        this.scene.confirmDialog?.show({
            title: 'リセットの確認', message, confirmLabel: 'リセットする',
            onConfirm: () => {
                const current = player.stats.inventory[index];
                if (!current || entryId(current) !== entryId(invItem)) return;
                if (s.resetStats) {
                    const refunded = player.resetStatPoints();
                    notify(`ステータスをリセットしました（${refunded}ポイント返還）。Pキーで振り直せます`, 'success');
                } else if (s.resetJob) {
                    player.resetJob();
                    notify('職業をリセットしました。街かチュートリアルの職業管理人で選び直してください', 'success');
                }
                removeFromInventory(player, index, 1);
                if (this.selectedIndex >= player.stats.inventory.length) {
                    this.selectedIndex = Math.max(0, player.stats.inventory.length - 1);
                }
                player.saveStats();
                if (this.scene.playerStatsUI) this.scene.playerStatsUI.update();
                this.refreshList();
            },
        });
    }

    // Uキー / 🔢ボタン: 個数を指定して使う（消耗品のみ。装備品・素材は対象外）
    handleUseMany() {
        const invItem = this.inventory[this.selectedIndex];
        if (!invItem || !this.scene.player) return;
        const item = ITEMS[entryId(invItem)];
        if (!item) return;

        if (item.type === 'weapon' || item.type === 'armor' || item.type === 'accessory') {
            this.scene.notificationUI?.show('装備品は個数を指定して使えません', 'info');
            return;
        }
        if (item.type === 'material') {
            this.scene.notificationUI?.show('街の鍛冶屋で装備に使用できます', 'info');
            return;
        }

        const count = entryCount(invItem);
        if (count <= 1 || item.stats?.resetStats || item.stats?.resetJob) {
            // 1個しかない/リセットの書は、個数を選ぶ意味が無いので通常の使用と同じ
            this.handleItemClick(this.selectedIndex, false);
            return;
        }

        const index = this.selectedIndex;
        this.scene.quantityDialog.show({
            title: '🔢 いくつ使う？',
            itemName: item.name,
            max: count,
            confirmLabel: '使う',
            onConfirm: (qty) => {
                // ダイアログを開いている間にインベントリが変わっていないか確認してから使う
                const current = this.scene.player.stats.inventory[index];
                if (!current || entryId(current) !== entryId(invItem)) return;
                const actualQty = Math.min(qty, entryCount(current));
                this.scene.confirmDialog?.show({
                    title: 'アイテム使用の確認',
                    message: `${item.name} × ${actualQty} を使いますか？`, confirmLabel: '使う',
                    onConfirm: () => {
                        const latest = this.scene.player?.stats.inventory[index];
                        if (!latest || entryId(latest) !== entryId(invItem)) return;
                        this.useItem(index, false, Math.min(actualQty, entryCount(latest)));
                        this.refreshList();
                        this.updateSelection();
                    },
                });
            },
        });
    }

    // 🗑️ / Delete: 個数を選んで捨てる。売るのはショップ（ShopUI の「売る」）からだけ。
    handleItemDiscard() {
        if (this.selectedIndex < 0 || this.selectedIndex >= this.inventory.length) return;
        const player = this.scene.player;
        if (!player) return;

        const index = this.selectedIndex;
        const invItem = this.inventory[index];
        const itemId = entryId(invItem);
        const item = ITEMS[itemId];
        if (!item) return;

        // 装備中の1個は捨てられない（同じ装備を複数持っていれば、余った分は捨てられる）
        const maxDiscard = removableCount(player, invItem);
        if (maxDiscard <= 0) {
            this.scene.notificationUI?.show('装備中のアイテムは捨てられません', 'error');
            return;
        }

        this.scene.quantityDialog.show({
            title: '🗑️ 捨てる',
            itemName: `${item.name}${entryCount(invItem) > 1 ? `（所持 ${entryCount(invItem)}）` : ''}`,
            max: maxDiscard,
            confirmLabel: '捨てる',
            onConfirm: (qty) => {
                const current = player.stats.inventory[index];
                if (!current || entryId(current) !== itemId) return;
                const n = Math.min(qty, removableCount(player, current));
                if (n <= 0) return;
                this.scene.confirmDialog?.show({
                    title: 'アイテム破棄の確認',
                    message: `${item.name} × ${n} を捨てます。この操作は取り消せません。`,
                    confirmLabel: '捨てる',
                    onConfirm: () => {
                        const latest = player.stats.inventory[index];
                        if (!latest || entryId(latest) !== itemId) return;
                        const actual = Math.min(n, removableCount(player, latest));
                        if (actual <= 0) return;
                        removeFromInventory(player, index, actual);
                        if (this.selectedIndex >= player.stats.inventory.length) {
                            this.selectedIndex = Math.max(0, player.stats.inventory.length - 1);
                        }
                        player.saveStats();
                        this.scene.notificationUI?.show(`${item.name} を${actual > 1 ? ` ${actual}個 ` : ''}捨てました`, 'info');
                        this.refreshList();
                        this.updateSelection();
                    },
                });
            },
        });
    }

    // ✏️ アイテム改名
    handleItemRename() {
        if (this.selectedIndex < 0 || this.selectedIndex >= this.inventory.length) return;
        const player = this.scene.player;
        if (!player) return;

        const invItem = this.inventory[this.selectedIndex];
        const itemId = entryId(invItem);
        const item = ITEMS[itemId];
        if (!item) return;

        const newName = prompt(`「${item.name}」の新しい名前を入力してください:`, item.name);
        if (newName !== null && newName.trim()) {
            const trimmed = newName.trim();
            item.name = trimmed;
            if (ITEMS[itemId]) ITEMS[itemId].name = trimmed;
            if (player.stats.customItems && player.stats.customItems[itemId]) {
                player.stats.customItems[itemId].name = trimmed;
            }
            player.saveStats();
            this.scene.notificationUI?.show(`✨ 「${trimmed}」に改名しました！`, 'success');
            this.refreshList();
            this.updateSelection();
        }
    }
}
