import { writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SKILLS, SKILLS_BY_JOB } from '../../client/data/skills/skillRegistry.js';

const outPath = resolve(process.cwd(), '../docs/skill-vfx-matrix.csv');
const vfxSource = readFileSync(resolve(process.cwd(), '../client/systems/skillEffects.js'), 'utf8');
const jobBySkill = new Map();
for (const [job, ids] of Object.entries(SKILLS_BY_JOB)) {
    for (const id of ids) if (!jobBySkill.has(id)) jobBySkill.set(id, job);
}
const field = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
const rows = [[
    'スキルID', '名称', '職業・系統', '分類', '属性', '演出コンセプト', '発動', '飛翔・攻撃', '着弾', '継続・余韻',
    '演出方式', '実装状況', '動作確認'
]];

function profile(id, skill) {
    const active = skill.type === 'active';
    const support = skill.vfx === 'support' || skill.targetType === 'party'
        || skill.effect?.buffType || skill.effect?.healPower;
    const projectile = skill.vfx === 'projectile' || skill.rangeType === 'line' || skill.rangeType === 'fan';
    const magical = !!skill.element || skill.vfx === 'blast' || support
        || ['summon', 'mega_summon', 'demon_lord_summon', 'undead_knight_summon', 'beast_king_summon',
            'great_spirit_summon', 'spirit_bolt', 'spirit_lance', 'arcane_barrage'].includes(id);
    const type = !active ? 'パッシブ' : support ? '支援・回復・防御'
        : magical ? '魔法・属性攻撃' : projectile ? '飛翔・射撃' : '近接・範囲攻撃';
    const family = skill.element || (support ? '支援' : magical ? '魔力' : projectile ? '物理弾' : '物理');
    const concept = !active ? '発動VFXなし。効果発生時の戦闘フィードバックに委ねる'
        : `${family}のピクセル演出。ID別分岐またはID由来の配置・角度差で識別`;
    const cast = !active ? 'なし' : magical ? '足元の短い回転魔法陣（低スペック時は簡略）'
        : support ? '対象位置の短いリング・粒子' : '使用者位置の短い発動合図';
    const attack = !active ? 'なし' : projectile ? '方向ベクトルに沿う弾道・短い残像'
        : support ? '対象範囲を隠さないリング・上昇粒子' : '斬撃・衝撃・属性粒子';
    const impact = !active ? 'なし' : support ? '対象位置への視覚合図' : '短いピクセル粒子・リング';
    const sustain = !active ? '常時効果はVFXを追加しない' : skill.effect?.zone ? '既存ゾーン表示（地面Yソート）' : '短時間で破棄';
    const special = active && (vfxSource.includes(`'${id}'`) || vfxSource.includes(`"${id}"`));
    const style = !active ? '発動演出対象外' : special ? 'ID別専用分岐＋共通ピクセル演出' : '共通ピクセル演出（IDシード差）';
    return [id, skill.name, jobBySkill.get(id) || (id.includes('buff') ? '共通' : 'ユニーク・共通'), type,
        skill.element || 'なし', concept, cast, attack, impact, sustain, style,
        active ? '実装済（コード上）' : '対象外（パッシブ）', active ? '未実機確認' : '対象外'];
}

for (const [id, skill] of Object.entries(SKILLS)) rows.push(profile(id, skill));
rows.push(['basic_attack', '通常攻撃', '共通', '通常攻撃', 'なし', '短い白い斬撃と軌跡', '武器前方の短い閃き', '短い三日月斬撃', '通常ヒット演出', '150msで破棄', '共通専用処理', '実装済（コード上）', '未実機確認']);
rows.sort((a, b) => a[0] === 'スキルID' ? -1 : b[0] === 'スキルID' ? 1 : a[0].localeCompare(b[0], 'ja'));
writeFileSync(outPath, `${rows.map(row => row.map(field).join(',')).join('\n')}\n`);
console.log(`Wrote ${rows.length - 1} rows to ${outPath}`);
