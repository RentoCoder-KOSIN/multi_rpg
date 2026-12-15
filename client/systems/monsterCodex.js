import { getAllEnemyStats } from '../data/enemyStats.js';
import { checkAchievements } from './achievementTracker.js';

/** Record server-defined encounters and defeat/drop history in the existing save payload. */
export function recordMonsterEncounter(player, type, { defeated = false, drops = [] } = {}) {
    if (!player?.isLocal || !player.stats || typeof type !== 'string') return false;
    if (!Object.hasOwn(getAllEnemyStats(), type)) return false;

    const codex = player.stats.monsterCodex ||= {};
    const existed = !!codex[type];
    const entry = codex[type] ||= { seen: true, kills: 0, drops: [] };
    let changed = !existed || !entry.seen;
    entry.seen = true;
    if (!Number.isFinite(entry.kills) || entry.kills < 0) entry.kills = 0;
    if (!Array.isArray(entry.drops)) entry.drops = [];
    if (defeated) {
        entry.kills += 1;
        changed = true;
    }
    drops.forEach(id => {
        if (typeof id === 'string' && id.length <= 80 && !entry.drops.includes(id)) {
            entry.drops.push(id);
            changed = true;
        }
    });
    if (changed) {
        checkAchievements(player);
        player.saveStats?.();
        player.scene?.monsterCodexUI?.refreshIfOpen();
    }
    return changed;
}
