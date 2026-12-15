/** Persistent discovery history for non-stackable equipment. */
export function recordEquipmentDiscovery(stats, itemId, items) {
    const item = items?.[itemId];
    if (!stats || !item || !['weapon', 'armor', 'accessory'].includes(item.type)) return false;
    const codex = stats.equipmentCodex ||= {};
    if (codex[itemId]) return false;
    codex[itemId] = { discoveredAt: Date.now() };
    return true;
}

export function getEquipmentDiscoveryCount(stats) {
    return Object.keys(stats?.equipmentCodex || {}).length;
}
