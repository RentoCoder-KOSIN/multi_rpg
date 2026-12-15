/**
 * 共通スキル（全職業で使用可能）
 * 各種バフなど支援系スキル。回復スキルは priestSkills.js に定義する。
 */
import { defineSkill } from '../schema.js';

export const BUFF_SKILLS = {
    attack_buff: defineSkill({
        id: 'attack_buff', vfx: 'support',
        name: 'アタックブースト',
        type: 'active',
        cd: 30000,
        mpCost: 30,
        unlockCost: 100,
        range: 300,
        rangeType: 'circle',
        targetType: 'party',
        color: 0xff4500,
        icon: '⚔️',
        description: '味方の攻撃力を一定時間上昇させる。'
    }),
    defense_buff: defineSkill({
        id: 'defense_buff', vfx: 'support',
        name: 'プロテクション',
        type: 'active',
        cd: 30000,
        mpCost: 30,
        unlockCost: 100,
        range: 300,
        rangeType: 'circle',
        targetType: 'party',
        color: 0x4169e1,
        icon: '🛡️',
        description: '味方の防御力を一定時間上昇させる。'
    }),
    speed_buff: defineSkill({
        id: 'speed_buff', vfx: 'support',
        name: 'ヘイスト',
        type: 'active',
        cd: 30000,
        mpCost: 25,
        unlockCost: 100,
        range: 300,
        rangeType: 'circle',
        targetType: 'party',
        color: 0x00ffff,
        icon: '👟',
        description: '味方の移動速度を一定時間上昇させる。'
    }),
    summon_boost: defineSkill({
        id: 'summon_boost', vfx: 'support',
        name: 'サモンブースト',
        type: 'active',
        cd: 45000,
        mpCost: 50,
        unlockCost: 200,
        range: 500,
        rangeType: 'circle',
        targetType: 'party',
        color: 0x9370db,
        icon: '🐲',
        description: '味方の召喚獣を大幅に強化する。'
    }),
};
