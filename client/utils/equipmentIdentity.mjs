const EQUIPMENT_TYPES = new Set(['weapon', 'armor', 'accessory']);

function createUid(slot = 'item') {
    return `gear_${slot}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Normalize old inventory entries and bind equipped slots to stable item UIDs. */
export function migrateEquipmentIdentity({
    inventory = [], equipment = {}, equipmentOptions = {}, equipmentUid = {},
    itemEnhanceLevels = {}, slotEnhanceLevels = {}, items = {}, uidFactory = createUid,
}) {
    const normalizedInventory = (Array.isArray(inventory) ? inventory : []).map((entry, index) => {
        const id = typeof entry === 'string' ? entry : entry?.id;
        const normalized = typeof entry === 'string' ? { id, count: 1 } : { ...entry };
        if (EQUIPMENT_TYPES.has(items[id]?.type) && !normalized.uid) {
            normalized.uid = uidFactory(`inventory_${index}`);
        }
        return normalized;
    });

    const nextEquipmentUid = { ...equipmentUid };
    const nextEnhanceLevels = { ...itemEnhanceLevels };
    const claimed = new Set(Object.values(nextEquipmentUid).filter(Boolean));

    for (const slot of ['weapon', 'armor', 'relic']) {
        const itemId = equipment[slot];
        if (!itemId || nextEquipmentUid[slot]) continue;
        const options = equipmentOptions[slot];
        const candidate = normalizedInventory.find(entry => {
            if (entry?.id !== itemId || !entry.uid || claimed.has(entry.uid)) return false;
            return !options || JSON.stringify(entry.options || null) === JSON.stringify(options);
        });
        const uid = candidate?.uid || uidFactory(`equipped_${slot}`);
        nextEquipmentUid[slot] = uid;
        claimed.add(uid);

        if (nextEnhanceLevels[uid] === undefined) {
            const oldValue = nextEnhanceLevels[itemId] ?? slotEnhanceLevels[slot] ?? 0;
            if (oldValue > 0) nextEnhanceLevels[uid] = oldValue;
        }
    }

    return {
        inventory: normalizedInventory,
        equipmentUid: nextEquipmentUid,
        itemEnhanceLevels: nextEnhanceLevels,
    };
}
