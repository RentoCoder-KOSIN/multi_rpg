import { SKILLS } from '../client/data/skills/skillRegistry.js';
import { JOBS } from '../client/data/jobs.js';
import { ITEMS } from '../client/data/items.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ENEMY_STATS } = require('../server/data/enemyStats.js');
const items = Object.values(ITEMS);
const enemies = Object.values(ENEMY_STATS);
const records = [];

for (const skill of Object.values(SKILLS)) records.push({ id: skill.id, kind: 'skill_effect', name: skill.name, description: skill.description, element: skill.element, effect: skill.effect, targetType: skill.targetType, hitType: skill.hitType, rangeType: skill.rangeType, vfx: skill.vfx });
for (const [enemyKey, enemy] of Object.entries(ENEMY_STATS)) records.push({ id: enemyKey, kind: enemy.size === 'boss' ? 'boss' : 'enemy', name: enemy.displayName || enemy.name || enemyKey, description: `${enemy.size || 'small'} ${enemy.element || 'neutral'} fantasy enemy, level ${enemy.level || 1}`, element: enemy.element, size: enemy.size, level: enemy.level, sprite: enemy.sprite });
for (const job of Object.values(JOBS)) records.push({ id: job.id, kind: 'character', name: job.name || job.id, description: `${job.description || ''}; ${job.type || 'adventurer'} fantasy RPG character` });
for (const item of items) {
  const kind = ['weapon', 'armor', 'accessory'].includes(item.type) ? 'equipment' : 'item';
  records.push({ id: item.id, kind, name: item.name || item.id, description: item.description || '', itemType: item.type, rarity: item.rarity, level: item.level, element: item.element, stats: item.stats });
}
process.stdout.write(JSON.stringify(records));
