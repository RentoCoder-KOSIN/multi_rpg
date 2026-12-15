const { DEFAULT_HP, DEFAULT_LEVEL } = require("../config");
const { players, playerToParty } = require("../state");
const { getPlayersOnMap } = require("../utils/socketUtils");
const { cleanJobId } = require("../utils/sanitize");
const { isAbyssInstanceKey } = require("../utils/mapKeys");

module.exports = function registerMapHandlers(socket, { enemyService, partyService, abyssService }) {
    const playerId = socket.data.playerId;

    // プレイヤーを指定マップに参加させ、現在の状況を本人に、参加を他の人に通知する
    function enterMap({ mapKey, x, y, hp, maxHp, level, mp, maxMp, job, activeTitle, activeTitleColor }) {
        // 無限の深淵の挑戦中インスタンスには、開始済みの部屋のメンバーしか入れない
        // （開始後の途中参加の禁止。ワープなどで直接入ろうとしても弾く）
        if (isAbyssInstanceKey(mapKey) && !abyssService.canEnterInstance(playerId, mapKey)) {
            socket.emit("abyssRunInvalid", { error: "この挑戦には参加できません（すでに終了したか、開始後のため参加できません）" });
            return;
        }
        // ダンジョン以外のマップへ移ったら、待機室・挑戦中の部屋から抜けたことにする
        abyssService.onMapEntered(playerId, mapKey);

        // Values the client did not send fall back to what we already know, then to defaults
        const prev = players[playerId];
        const stats = {
            hp: hp ?? prev?.hp ?? DEFAULT_HP,
            maxHp: maxHp || prev?.maxHp || DEFAULT_HP,
            level: level || prev?.level || DEFAULT_LEVEL,
            mp: mp ?? prev?.mp ?? 0,
            maxMp: maxMp ?? prev?.maxMp ?? 0,
            job: cleanJobId(job) || prev?.job || "none",
            activeTitle: activeTitle !== undefined ? activeTitle : (prev?.activeTitle || null),
            activeTitleColor: activeTitleColor || prev?.activeTitleColor || '#ffff00'
        };

        socket.data.map = mapKey;
        socket.join(`map:${mapKey}`);
        socket.data.serverCooldowns ||= {};
        socket.data.serverActions ||= {};
        socket.data.serverMp = Number.isFinite(socket.data.serverMp)
            ? socket.data.serverMp
            : Number(socket.data.combatProfile?.mp) || 0;
        players[playerId] = {
            x, y, map: mapKey, ...stats, summon: null,
            combatProfile: socket.data.combatProfile || null,
            abyssRunBonuses: socket.data.abyssRunBonuses || null,
            serverCooldowns: socket.data.serverCooldowns,
            serverActions: socket.data.serverActions,
            serverMp: socket.data.serverMp,
            serverMpUpdatedAt: socket.data.serverMpUpdatedAt,
        };

        // 最新の動的情報を送信
        socket.emit("currentPlayers", getPlayersOnMap(mapKey));
        socket.emit("currentEnemies", enemyService.getEnemiesOnMap(mapKey));

        // 同じマップの他のプレイヤーに新しいプレイヤーを通知
        socket.to(`map:${mapKey}`).emit("newPlayer", { id: playerId, x, y, ...stats, summon: null });

        // Party members see the new map name and stats right away
        const partyId = playerToParty[playerId];
        if (partyId) partyService.broadcastPartyUpdate(partyId);
    }

    // 初回のマップ参加（シーン開始時）
    socket.on("newPlayer", (data) => {
        console.log("[newPlayer]", socket.id, "playerId:", playerId, "map:", data.mapKey);

        const oldMap = socket.data.map;
        if (oldMap && oldMap !== data.mapKey) {
            socket.leave(`map:${oldMap}`);
        }

        enterMap(data);
    });

    // マップ移動
    socket.on("mapChange", (data) => {
        const oldMap = socket.data.map;
        if (oldMap === data.mapKey) return;

        socket.leave(`map:${oldMap}`);
        socket.to(`map:${oldMap}`).emit("playerDisconnected", playerId);

        // 召喚獣は一旦リセットされる。維持する場合はクライアントがこのあと spawn を送る
        enterMap(data);
    });

    // 初回接続直後はRenderのコールドスタートや通信遅延で初期スナップショットを
    // 取りこぼす場合があるため、クライアントからの再要求にも現在の敵一覧を返す。
    socket.on("requestCurrentEnemies", () => {
        const mapKey = socket.data.map;
        if (!mapKey) return;
        socket.emit("currentEnemies", enemyService.getEnemiesOnMap(mapKey));
    });
};
