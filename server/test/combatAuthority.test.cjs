const test = require("node:test");
const assert = require("node:assert/strict");
const { validateCombatHit, authorizedAreaEffect, rollAuthorizedControl, manifest } = require("../utils/combatAuthority");

function player(overrides = {}) {
    return {
        id: "p1", x: 0, y: 0, map: "field", hp: 100,
        combatProfile: {
            level: 20, atk: 100, def: 20, maxHp: 500, mp: 100, maxMp: 100, critChance: 0,
            job: "mage", activeSkills: ["fireball"], unlockedSkills: ["fireball"],
            cooldownMult: 1, multiHit: 1,
        },
        serverCooldowns: {}, serverActions: {},
        ...overrides,
    };
}

test("server calculates damage from the persisted profile and ignores client damage values", () => {
    const attacker = player();
    const enemy = { id: "e1", x: 40, y: 0, hp: 5000, level: 20, def: 10, element: "earth", type: "slime" };
    const result = validateCombatHit({ player: attacker, enemy, skillId: "fireball", actionId: "action-0001", damage: 999999 });
    assert.equal(result.ok, true);
    assert.ok(result.damage > 100 && result.damage < 10000);
    assert.equal(result.skill.id, "fireball");
});

test("skill actions require a learned slotted skill, valid range, and server cooldown", () => {
    const enemy = { id: "e1", x: 40, y: 0, hp: 5000, level: 20, def: 0 };
    const notLearned = player({ combatProfile: { ...player().combatProfile, activeSkills: [], unlockedSkills: [] } });
    assert.equal(validateCombatHit({ player: notLearned, enemy, skillId: "fireball", actionId: "action-0002", damage: 10 }).reason, "skill_not_authorized");

    const farEnemy = { ...enemy, x: 700 };
    assert.equal(validateCombatHit({ player: player(), enemy: farEnemy, skillId: "fireball", actionId: "action-0003", damage: 10 }).reason, "out_of_range");

    const attacker = player();
    assert.equal(validateCombatHit({ player: attacker, enemy, skillId: "fireball", actionId: "action-0004", damage: 10 }).ok, true);
    assert.equal(validateCombatHit({ player: attacker, enemy, skillId: "fireball", actionId: "action-0005", damage: 10 }).reason, "cooldown");
});

test("combat manifest covers all client skills and unsupported effect packets cannot invent damage types", () => {
    assert.equal(Object.keys(manifest.skills).length, 175);
    const attacker = player({ combatProfile: { ...player().combatProfile, poisonChance: 0 } });
    const enemy = { id: "e1", x: 10, y: 0, hp: 500, level: 1, def: 0 };
    assert.equal(validateCombatHit({ player: attacker, enemy, skillId: "dot_poison", actionId: "action-0006", damage: 100 }).reason, "skill_not_authorized");
});

test("area effects require a learned slotted skill and use server-defined values", () => {
    const profile = player().combatProfile;
    profile.unlockedSkills.push("smoke_bomb");
    profile.activeSkills.push("smoke_bomb");
    assert.deepEqual(authorizedAreaEffect(profile, "smoke_bomb", "smoke"), {
        type: "smoke", range: 200, duration: 8000, missChance: 0.5,
    });
    assert.equal(authorizedAreaEffect(profile, "smoke_bomb", "provoke"), null);
    assert.equal(authorizedAreaEffect({ ...profile, activeSkills: [] }, "smoke_bomb", "smoke"), null);
    assert.equal(authorizedAreaEffect(profile, "not_a_skill", "smoke"), null);
});

test("control status duration comes from the server definition, not the client packet", () => {
    const originalRandom = Math.random;
    Math.random = () => 0;
    try {
        const hammer = manifest.skills.hammer_strike;
        assert.deepEqual(rollAuthorizedControl({}, hammer, { paralyzeMs: 5000 }), {
            type: "paralyze", duration: 1800,
        });
        assert.deepEqual(rollAuthorizedControl({ freezeChance: 1 }, {}, { freezeMs: 50 }), {
            type: "freeze", duration: 3000,
        });
    } finally {
        Math.random = originalRandom;
    }
});
