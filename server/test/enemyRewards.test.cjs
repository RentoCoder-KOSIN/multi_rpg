const test = require("node:test");
const assert = require("node:assert/strict");
const state = require("../state");
const registerEnemyHandlers = require("../handlers/enemy");

test("server removes defeated enemies for the map but grants rewards only to damage contributors", () => {
    const received = { attacker: [], spectator: [] };
    const attacker = {
        id: "socket-attacker", data: { playerId: "attacker", map: "test_field" },
        on() {}, emit(event, payload) { received.attacker.push({ event, payload }); },
    };
    const spectator = {
        id: "socket-spectator", data: { playerId: "spectator" },
        emit(event, payload) { received.spectator.push({ event, payload }); },
    };
    Object.assign(state.players, {
        attacker: { x: 0, y: 0, map: "test_field", hp: 100, level: 20 },
        spectator: { x: 10, y: 0, map: "test_field", hp: 100, level: 20 },
    });
    state.enemies.test_field = {
        target: { id: "target", type: "slime", x: 20, y: 0, hp: 30, maxHp: 30, exp: 90, gold: 30, drops: [], noAutoRespawn: true },
    };
    const io = { sockets: { sockets: new Map([[attacker.id, attacker], [spectator.id, spectator]]) } };
    const handlers = {};
    attacker.on = (event, callback) => { handlers[event] = callback; };
    registerEnemyHandlers(attacker, {
        io,
        aiManager: { unregisterEnemy() {} },
        enemyService: { respawnEnemy() {} },
        abyssService: { onEnemyDefeated() {} },
    });

    try {
        handlers.enemyHit({ id: "target", damage: 30 });
        const attackerResult = received.attacker.find(entry => entry.event === "enemyDefeated").payload;
        const spectatorResult = received.spectator.find(entry => entry.event === "enemyDefeated").payload;
        assert.equal(attackerResult.rewardEligible, true);
        assert.equal(attackerResult.exp, 90);
        assert.equal(attackerResult.gold, 30);
        assert.equal(spectatorResult.rewardEligible, false);
        assert.equal(spectatorResult.exp, 0);
        assert.deepEqual(spectatorResult.drops, []);
        handlers.enemyHit({ id: "target", damage: 30 });
        assert.equal(received.attacker.filter(entry => entry.event === "enemyDefeated").length, 1);
    } finally {
        delete state.players.attacker;
        delete state.players.spectator;
        delete state.enemies.test_field;
        delete state.playerToParty.attacker;
        delete state.parties.test_party;
    }
});
