const test = require("node:test");
const assert = require("node:assert/strict");
const { selectBossPhase, isInsideBossAttack } = require("../utils/bossCombat");
const { ENEMY_STATS } = require("../data/enemyStats");

const phases = [
    { id: "rage", name: "怒り", threshold: 0.6 },
    { id: "final", name: "終焉", threshold: 0.3 },
];

test("selects phases from server HP thresholds without skipping the final phase", () => {
    assert.equal(selectBossPhase({ hp: 100, maxHp: 100 }, phases).id, "phase_1");
    assert.equal(selectBossPhase({ hp: 60, maxHp: 100 }, phases).id, "rage");
    assert.equal(selectBossPhase({ hp: 10, maxHp: 100 }, phases).id, "final");
});

test("checks circle and directional line telegraphs with the same shape used by server hits", () => {
    const circle = { shape: "circle", targetX: 10, targetY: 10, radius: 20 };
    assert.equal(isInsideBossAttack({ x: 25, y: 10 }, circle), true);
    assert.equal(isInsideBossAttack({ x: 40, y: 10 }, circle), false);

    const line = { shape: "line", startX: 0, startY: 0, dirX: 1, dirY: 0, length: 100, width: 20 };
    assert.equal(isInsideBossAttack({ x: 50, y: 8 }, line), true);
    assert.equal(isInsideBossAttack({ x: 50, y: 11 }, line), false);
    assert.equal(isInsideBossAttack({ x: 110, y: 0 }, line), false);
});

test("every configured boss has telegraphed phase changes", () => {
    const bosses = Object.values(ENEMY_STATS).filter(enemy => enemy.size === "boss");
    assert.ok(bosses.length > 0);
    for (const boss of bosses) {
        assert.equal(boss.bossPhases.length, 2, `${boss.id} phase count`);
        assert.ok(boss.bossPhases.every(phase => phase.shape && phase.windupMs >= 800));
    }
});
