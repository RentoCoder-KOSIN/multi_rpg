const manifest = require("../data/combatManifest.json");
const { getLevelDiffMultiplier } = require("./levelScaling");

const STRONG_AGAINST = {
    fire: ["earth"], earth: ["wind"], wind: ["thunder"], thunder: ["water"], water: ["fire"],
    light: ["dark"], dark: ["light"],
};
const ELEMENT_MULTIPLIER = { advantage: 1.7, disadvantage: 0.6 };
const MAX_ACTION_AGE_MS = 10_000;
const MAX_HITS_PER_TARGET = 32;

function asFinite(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function multiplierFor(attack, defense) {
    if (!attack || !defense || attack === defense) return 1;
    if ((STRONG_AGAINST[attack] || []).includes(defense)) return ELEMENT_MULTIPLIER.advantage;
    if ((STRONG_AGAINST[defense] || []).includes(attack)) return ELEMENT_MULTIPLIER.disadvantage;
    return 1;
}

function elementMultiplier(skillElement, weaponElement, targetElement) {
    const weapons = Array.isArray(weaponElement) ? weaponElement : [weaponElement].filter(Boolean);
    let weaponMult = 1, selectedWeapon = weapons[0] || null;
    weapons.forEach(element => {
        const value = multiplierFor(element, targetElement);
        if (value > weaponMult) { weaponMult = value; selectedWeapon = element; }
    });
    if (skillElement && selectedWeapon) {
        return (multiplierFor(skillElement, targetElement) * 7 + weaponMult * 3) / 10;
    }
    return multiplierFor(skillElement || selectedWeapon, targetElement);
}

function combatProfile(player) {
    const profile = player?.combatProfile;
    const stats = profile && typeof profile === "object" ? profile : null;
    if (!stats || !(asFinite(stats.atk) > 0) || !Number.isFinite(asFinite(stats.level))) return null;
    return stats;
}

function authorizedSkill(stats, skillId) {
    if (skillId === "basic_attack") return { id: skillId, type: "active", damageMult: 1.4, cd: 500, range: manifest.jobs[stats.job]?.attackRange || 80, multiHits: 1 };
    if (skillId === "summon_attack") {
        const summonSkills = ["summon", "mega_summon", "demon_lord_summon", "undead_knight_summon", "beast_king_summon", "great_spirit_summon"];
        return Array.isArray(stats.unlockedSkills) && stats.unlockedSkills.some(id => summonSkills.includes(id))
            ? { id: skillId, type: "summon", damageMult: 2.2, cd: 750, range: 560, multiHits: 1 }
            : null;
    }
    if (skillId === "dot_poison" || skillId === "dot_burn" || skillId === "dot_bleed") {
        const statusKey = skillId.slice(4);
        const hasProc = asFinite(stats[`${statusKey}Chance`]) > 0 ||
            (statusKey === "bleed" && Array.isArray(stats.extraStatusEffects) && stats.extraStatusEffects.some(effect => effect?.key === "bleed" && asFinite(effect.chance) > 0));
        if (!hasProc) return null;
        return { id: skillId, type: "dot", damageMult: 0, cd: 600, range: 560, multiHits: 1 };
    }
    const skill = manifest.skills[skillId];
    if (!skill || skill.type !== "active" || skill.damageMult <= 0) return null;
    if (!Array.isArray(stats.unlockedSkills) || !stats.unlockedSkills.includes(skillId)) return null;
    if (!Array.isArray(stats.activeSkills) || !stats.activeSkills.includes(skillId)) return null;
    return skill;
}

function authorizedAreaEffect(stats, skillId, requestedType) {
    const skill = typeof skillId === "string" ? manifest.skills[skillId] : null;
    if (!skill || skill.type !== "active" || !Array.isArray(stats?.unlockedSkills) || !stats.unlockedSkills.includes(skillId)
        || !Array.isArray(stats?.activeSkills) || !stats.activeSkills.includes(skillId)) return null;
    const effect = skill.effect || {};
    if (requestedType === "smoke" && effect.smoke === true && Number.isFinite(effect.smokeEnemyMissChance)) {
        return { type: "smoke", range: Math.max(40, Math.min(500, asFinite(skill.range, 80))),
            duration: Math.max(0, Math.min(15000, asFinite(effect.buffDuration))), missChance: Math.max(0, Math.min(0.9, asFinite(effect.smokeEnemyMissChance))) };
    }
    if (requestedType === "provoke" && (effect.taunt === true || effect.pullEnemies === true)) {
        return { type: "provoke", range: Math.max(40, Math.min(500, asFinite(skill.range, 80))),
            duration: effect.taunt ? Math.max(0, Math.min(15000, asFinite(effect.tauntDuration))) : 0,
            pull: effect.pullEnemies === true };
    }
    return null;
}

function calculateDamage(stats, enemy, skill, player) {
    let attack = asFinite(stats.atk);
    attack *= Math.max(0.25, Math.min(4, asFinite(stats.atkMultiplier, 1)));
    if (player.abyssRunBonuses?.attackMultiplier) attack *= Math.max(0.5, Math.min(2, asFinite(player.abyssRunBonuses.attackMultiplier, 1)));
    const level = Math.max(1, asFinite(stats.level, 1));
    const targetLevel = Math.max(1, asFinite(enemy.level, 1));

    if (skill.type === "dot") {
        if (skill.id === "dot_poison") return Math.max(1, Math.ceil(asFinite(stats.poisonDamage, attack * 0.1)));
        if (skill.id === "dot_burn") return Math.max(1, Math.ceil(asFinite(stats.burnDamage, attack * 0.12)));
        return Math.max(1, Math.ceil(attack * 0.1));
    }

    if (skill.type === "summon") {
        let amount = Math.ceil((asFinite(stats.int) * 1.2 + attack * 0.6) * getLevelDiffMultiplier(level, targetLevel));
        if (Math.random() < Math.max(0, Math.min(0.75, asFinite(stats.critChance)))) amount = Math.ceil(amount * 1.5);
        return Math.max(1, amount - Math.max(0, asFinite(enemy.def)));
    }

    let amount = Math.ceil(attack * skill.damageMult * getLevelDiffMultiplier(level, targetLevel));
    if (skill.defScaling) amount += Math.ceil(asFinite(stats.def) * skill.defScaling);
    if (skill.hpScaling) amount += Math.ceil(asFinite(stats.maxHp) * skill.hpScaling);
    const elementalBonus = Object.values(stats.elementDamage || {}).reduce((sum, n) => sum + Math.max(0, asFinite(n)), 0);
    const critChance = Math.max(0, Math.min(0.75, asFinite(stats.critChance) + asFinite(player.abyssRunBonuses?.critChance)));
    if (Math.random() < critChance) amount = Math.ceil(amount * Math.max(1, Math.min(4, asFinite(stats.critDamageMultiplier, 1.5))));
    amount += elementalBonus;
    amount = Math.ceil(amount * elementMultiplier(skill.element, stats.weaponElement, enemy.element));
    const defenseIgnore = Math.max(0, Math.min(1, asFinite(stats.defenseIgnore)));
    const defense = Math.floor(Math.max(0, asFinite(enemy.def)) * (1 - defenseIgnore));
    amount = Math.max(1, amount - defense);
    if (skill.effect?.vsUndead && ["skeleton", "ghost", "ruins_skeleton", "mummy_lord"].includes(enemy.type)) {
        amount = Math.ceil(amount * Math.min(3, asFinite(skill.effect.vsUndead, 1)));
    }
    return Math.max(1, Math.floor(amount));
}

function refreshServerMp(player, stats, now) {
    const maxMp = Math.max(0, asFinite(stats.maxMp));
    if (!Number.isFinite(player.serverMp)) player.serverMp = Math.max(0, Math.min(maxMp, asFinite(stats.mp)));
    if (!Number.isFinite(player.serverMpUpdatedAt)) player.serverMpUpdatedAt = now;
    const elapsedSeconds = Math.floor(Math.max(0, now - player.serverMpUpdatedAt) / 1000);
    if (elapsedSeconds > 0) {
        const regen = Math.max(1, Math.floor(maxMp * 0.01) + Math.floor(asFinite(stats.men) / 5)) + asFinite(stats.mpRegen);
        player.serverMp = Math.min(maxMp, player.serverMp + regen * elapsedSeconds);
        player.serverMpUpdatedAt += elapsedSeconds * 1000;
    }
}

/** Verify a player action once, then permit its bounded multi-target/multi-hit packets. */
function validateCombatHit({ player, enemy, skillId, actionId, damage, now = Date.now() }) {
    const stats = combatProfile(player);
    if (!stats) return { ok: false, reason: "no_server_profile" };
    if (typeof actionId !== "string" || actionId.length < 4 || actionId.length > 96) return { ok: false, reason: "invalid_action" };
    const skill = authorizedSkill(stats, skillId);
    if (!skill) return { ok: false, reason: "skill_not_authorized" };
    if (!Number.isFinite(Number(damage)) || Number(damage) <= 0) return { ok: false, reason: "invalid_damage" };
    if (skill.id === "summon_attack" && !player.summon?.active) return { ok: false, reason: "summon_missing" };
    const origin = skill.id === "summon_attack" && player.summon?.active ? player.summon : player;
    const distance = Math.hypot(asFinite(origin.x) - asFinite(enemy.x), asFinite(origin.y) - asFinite(enemy.y));
    const range = Math.min(560, Math.max(40, asFinite(skill.range, 80)));
    if (distance > range + 55) return { ok: false, reason: "out_of_range" };

    player.serverActions ||= {};
    player.serverCooldowns ||= {};
    refreshServerMp(player, stats, now);
    let action = player.serverActions[actionId];
    if (!action) {
        if (Object.keys(player.serverActions).length > 64) {
            for (const [id, old] of Object.entries(player.serverActions)) if (old.expiresAt <= now) delete player.serverActions[id];
            if (Object.keys(player.serverActions).length > 256) return { ok: false, reason: "too_many_actions" };
        }
        const cdKey = skill.id;
        const last = player.serverCooldowns[cdKey] || 0;
        let cooldown = skill.cd || 500;
        if (skill.id === "basic_attack") cooldown *= Math.max(0.5, Math.min(2, asFinite(manifest.jobs[stats.job]?.attackCooldownMult, 1)));
        if (skill.id !== "basic_attack" && stats.equipment?.weapon === "holy_weapon") cooldown *= 0.5;
        cooldown *= Math.max(0.25, Math.min(2, asFinite(stats.cooldownMult, 1)));
        if (now - last < Math.max(120, cooldown)) return { ok: false, reason: "cooldown" };
        const mpCost = skill.id === "basic_attack" || skill.type === "dot" || skill.type === "summon"
            || stats.equipment?.weapon === "holy_weapon"
            ? 0
            : Math.ceil(Math.max(0, asFinite(skill.mpCost)) * Math.max(0, Math.min(4, asFinite(stats.mpCostMult, 1))));
        if (player.serverMp < mpCost) return { ok: false, reason: "insufficient_mp", mp: player.serverMp };
        player.serverMp = Math.max(0, player.serverMp - mpCost);
        player.serverCooldowns[cdKey] = now;
        action = player.serverActions[actionId] = {
            skillId, expiresAt: now + MAX_ACTION_AGE_MS, hitsByTarget: Object.create(null), targets: new Set(), mpCost,
        };
    }
    if (action.skillId !== skillId || action.expiresAt <= now) return { ok: false, reason: "replayed_action" };
    const hits = action.hitsByTarget[enemy.id] || 0;
    const maxHits = Math.max(1, Math.min(MAX_HITS_PER_TARGET, (asFinite(stats.multiHit, 1) || 1) * Math.max(1, asFinite(skill.multiHits, 1))));
    if (hits >= maxHits) return { ok: false, reason: "hit_limit" };
    if (skill.maxTargets && !action.targets.has(enemy.id) && action.targets.size >= skill.maxTargets) return { ok: false, reason: "target_limit" };
    action.targets.add(enemy.id);
    action.hitsByTarget[enemy.id] = hits + 1;

    return { ok: true, damage: Math.min(calculateDamage(stats, enemy, skill, player), Math.max(1, Math.floor(enemy.hp))), skill, mp: player.serverMp };
}

function rollAuthorizedControl(stats, skill, data) {
    const effect = skill?.effect || {};
    const freezeChance = Math.max(0, Math.min(1, asFinite(effect.freezeChance, asFinite(stats.freezeChance))));
    const paralyzeChance = Math.max(0, Math.min(1, asFinite(effect.paralyzeChance, asFinite(stats.paralyzeChance))));
    // Client packet fields only indicate which effect was attempted. Never let
    // a modified client choose its own control duration.
    if (data.freezeMs && freezeChance > 0 && Math.random() < freezeChance) {
        return { type: "freeze", duration: Math.max(250, Math.min(5000, asFinite(effect.freezeMs, 3000))) };
    }
    if (data.paralyzeMs && paralyzeChance > 0 && Math.random() < paralyzeChance) {
        return { type: "paralyze", duration: Math.max(250, Math.min(5000, asFinite(effect.paralyzeMs, 2500))) };
    }
    return null;
}

module.exports = { validateCombatHit, rollAuthorizedControl, authorizedAreaEffect, manifest, calculateDamage };
