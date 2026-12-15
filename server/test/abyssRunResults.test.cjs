const test = require('node:test');
const assert = require('node:assert/strict');
const state = require('../state');
const { createAbyssService } = require('../services/abyssService');

test('leaving a started abyss run returns a player-specific summary', () => {
    const playerId = 'abyss-result-player';
    const roomId = `solo-${playerId}`;
    const room = {
        id: roomId, instanceKey: `abyss:${roomId}`, status: 'started', floor: 7,
        startedAt: Date.now() - 125000, createdAt: Date.now() - 130000,
        cleared: true, members: [playerId], participants: [playerId], hostId: playerId,
        runBoons: { [playerId]: [{ id: 'abyss_guard', name: '守護の残響' }] },
    };
    state.abyssRooms[roomId] = room;
    state.playerToAbyssRoom[playerId] = roomId;
    state.players[playerId] = { map: room.instanceKey, abyssRunBonuses: { attackMultiplier: 1.12 } };
    const io = { sockets: { sockets: new Map() } };
    const service = createAbyssService({ io, enemyService: {}, partyService: {} });

    try {
        const result = service.leave(playerId);
        assert.equal(result.ok, true);
        assert.equal(result.runResult.floor, 7);
        assert.equal(result.runResult.cleared, true);
        assert.equal(result.runResult.partySize, 1);
        assert.deepEqual(result.runResult.boons, [{ id: 'abyss_guard', name: '守護の残響' }]);
        assert.ok(result.runResult.durationMs >= 125000);
        assert.equal(state.players[playerId].abyssRunBonuses, null);
    } finally {
        if (room.emptyTimer) clearTimeout(room.emptyTimer);
        delete state.abyssRooms[roomId];
        delete state.playerToAbyssRoom[playerId];
        delete state.players[playerId];
    }
});
