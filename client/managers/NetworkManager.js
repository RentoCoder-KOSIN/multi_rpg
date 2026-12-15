// NetworkManager.js
import { SERVER_CONFIG } from '../config.js';
import { UI_FONT } from '../fontConfig.js';
import Player from '../entities/Player.js';
import { areEffectsEnabled, isCameraShakeEnabled } from '../utils/effectsSettings.js';
import { getSession, disableSaving, logout } from '../utils/saveStore.js';

// 通常の敵はヒット時にだけ攻撃イベントが届くため、命中地点に短い斬撃と衝撃波を描く。
function showEnemyAttackEffect(scene, attacker, target) {
    if (!scene?.add?.graphics || !target?.active) return;
    const dx = target.x - (attacker?.x ?? target.x - 1);
    const dy = target.y - (attacker?.y ?? target.y);
    const angle = Math.atan2(dy, dx);
    const fx = scene.add.graphics().setPosition(target.x, target.y - 16).setDepth(target.y + 100);

    fx.lineStyle(5, 0xff5638, 0.95);
    fx.strokeCircle(0, 0, 20);
    fx.lineStyle(3, 0xffe1a6, 0.95);
    for (const offset of [-0.48, 0, 0.48]) {
        const a = angle + Math.PI + offset;
        const r1 = 8, r2 = 38;
        fx.lineBetween(Math.cos(a) * r1, Math.sin(a) * r1, Math.cos(a) * r2, Math.sin(a) * r2);
    }
    scene.tweens.add({
        targets: fx,
        scale: 1.65,
        alpha: 0,
        duration: 240,
        ease: 'Cubic.Out',
        onComplete: () => fx.destroy()
    });
}

export default class NetworkManager {
    constructor(scene) {
        this.scene = scene;
        this.socket = null;
        this.currentMapKey = null;
        this.otherPlayers = {};
        this.enemies = {};
        this.pendingPlayers = [];
        this.pendingEnemies = [];
        this.pendingCurrentPlayers = null;
        this.callbacks = {
            onPlayerAdded: null,
            onPlayerRemoved: null,
            onEnemySpawned: null,
            onEnemyRemoved: null,
            onEnemyKilled: null,
            onSummonUpdate: null,
            onPartyUpdate: null,
            onPartyInvited: null,
            onPartyList: null,
            onPartyError: null,
            onChatMessage: null,
            onHealed: null,
            onBuffApplied: null,
            onAdminAction: null,
            onSkillUsed: null,
            // 無限の深淵（パーティー）
            onAbyssPartyEntered: null,  // 仲間が待機室に入った（参加しますか？）
            onAbyssPartyClosed: null,   // その募集が終わった（開始済み / 取りやめ）
            onAbyssRoomUpdate: null,    // 待機室・挑戦中の部屋のメンバー変化
            onAbyssStarted: null,       // ホストが開始した
            onAbyssFloorCleared: null,  // 階層の敵を倒しきった（報酬つき）
            onAbyssFloorStarted: null,  // 次の階層が始まった
            onAbyssRunInvalid: null     // 参加資格が無い / 終了済みの挑戦に入ろうとした
        };
        this.partyData = null; // { partyId, leader, members: [] }
        this.partyList = [];
        this.chatMessages = [];

        // プレイヤーIDはアカウントID（ログイン時にサーバーが発行）。
        // 端末ごとのランダムIDをやめたので、どのPCから入っても同じプレイヤーになる。
        this.session = getSession();
        this.playerId = this.session?.playerId || null;
        console.log('[NetworkManager] Player ID (account):', this.playerId);
    }

    connect(mapKey = 'tutorial', onConnected = null) {
        console.log('[NetworkManager] connect called with mapKey:', mapKey, 'currentMapKey:', this.currentMapKey, 'mapChanged:', this._mapChanged);

        if (this.currentMapKey) {
            this.clearAllOtherPlayers();
            this.clearAllEnemies();
        }

        if (this.socket && this.socket.connected) {
            // 既に接続している場合、マップが変更された場合は changeMap を呼び出す
            // これによりサーバーから currentPlayers が送られてくる
            if (this.currentMapKey !== mapKey) {
                this.currentMapKey = mapKey;
                this.clearAllOtherPlayers();
                // changeMap を呼び出すとサーバーから currentPlayers が送られてくる
                // mapChangeイベント内でサーバーがnewPlayerも送信するので、ここでは送信しない
                this.socket.emit("mapChange", {
                    mapKey,
                    x: this.scene.player?.x || 0,
                    y: this.scene.player?.y || 0,
                    ...this.getLocalStatsPayload()
                });
                // Renderのスリープ復帰時に初回の敵一覧を取りこぼしても、
                // マップ参加の直後に再取得して表示を復旧する。
                this.socket.emit("requestCurrentEnemies");

                if (mapKey === 'lobby') {
                    console.log('[NetworkManager] Emitting lobbyJoin (already connected)');
                    this.socket.emit('lobbyJoin');
                }
                // マップ変更時はnewPlayerを送信済みフラグを設定
                this._mapChanged = true;
            } else if (!this._mapChanged) {
                // 同じマップの場合で、かつマップ変更フラグが設定されていない場合のみ newPlayer を送信
                console.log('[NetworkManager] Same map and not changed, sending newPlayer');
                this.socket.emit("newPlayer", {
                    x: this.scene.player?.x || 0,
                    y: this.scene.player?.y || 0,
                    mapKey,
                    ...this.getLocalStatsPayload()
                });
                this.socket.emit("requestCurrentEnemies");
                if (mapKey === 'lobby') {
                    console.log('[NetworkManager] Emitting lobbyJoin (already connected)');
                    this.socket.emit('lobbyJoin');
                }
            } else {
                console.log('[NetworkManager] Same map but mapChanged flag is set, skipping newPlayer');
            }

            if (onConnected) onConnected();
            return;
        }

        // 新規接続時はフラグをリセット
        this._mapChanged = false;

        this.socket = io(SERVER_CONFIG.url, {
            reconnection: true,
            reconnectionAttempts: SERVER_CONFIG.reconnectAttempts,
            reconnectionDelay: SERVER_CONFIG.reconnectDelay,
            auth: {
                token: this.session?.token
            }
        });

        this.currentMapKey = mapKey;

        this.socket.on('connect', () => {
            console.log('Connected:', this.socket.id);
            // Socket.IO reconnects with a fresh server-side socket. Rooms and map
            // membership are lost on disconnect, so join the current location again
            // and receive a fresh currentEnemies snapshot.
            this._mapChanged = false;

            const activeMapKey = this.currentMapKey || mapKey;
            if (activeMapKey === 'lobby') {
                console.log('[NetworkManager] Emitting lobbyJoin!!');
                this.socket.emit('lobbyJoin');
            } else {
                this.socket.emit('newPlayer', {
                    x: this.scene.player?.x || 0,
                    y: this.scene.player?.y || 0,
                    mapKey: activeMapKey,
                    ...this.getLocalStatsPayload()
                });
            }
            // 初回のcurrentEnemiesがコールドスタート等で欠落した場合の再同期。
            this.socket.emit("requestCurrentEnemies");

            if (onConnected) onConnected();
        });

        this.socket.on('disconnect', () => console.log('Disconnected'));
        this.socket.on('connect_error', (err) => {
            console.error('Connect error:', err);
            // トークンが無効（期限切れ・アカウント不明）ならログインし直す
            if (err && err.message === 'unauthorized') {
                logout();
                alert('ログインの有効期限が切れました。もう一度ログインしてください。');
                window.location.reload();
            }
        });

        // 別の端末・タブで同じアカウントがログインした。こちらの保存を止めて、データの上書き事故を防ぐ
        this.socket.on('duplicateLogin', () => {
            disableSaving();
            alert('別の場所で同じアカウントがログインしました。この画面は終了します。');
            window.location.reload();
        });

        this.setupEventHandlers();
    }

    setupEventHandlers() {
        // ===== プレイヤー関連 =====
        this.socket.on("currentPlayers", (players) => {
            console.log('[NetworkManager] Received currentPlayers event');
            this.handleCurrentPlayers(players);
            // currentPlayersを受信した後、次のフレームまで待ってからマップ変更フラグをリセット
            // これにより、BaseGameSceneのconnectメソッドが正しく動作する
            if (this._mapChanged && this.scene && this.scene.time) {
                this.scene.time.delayedCall(100, () => {
                    console.log('[NetworkManager] Resetting mapChanged flag after delay');
                    this._mapChanged = false;
                });
            }
        });
        this.socket.on("newPlayer", (data) => {
            console.log('[NetworkManager] Received newPlayer event:', data);
            if (data.id !== this.playerId) {
                console.log('[NetworkManager] Adding other player:', data.id);
                const other = this.addOtherPlayer(data.id, data.x, data.y, data.hp, data.maxHp, data.level, data.mp, data.maxMp);
                if (other) {
                    other.activeTitle = data.activeTitle || null;
                    other.activeTitleColor = data.activeTitleColor || '#ffff00';
                    if (other.nameUI) other.nameUI.setTitle(other.activeTitle, other.activeTitleColor);
                }
            } else {
                console.log('[NetworkManager] Ignoring own player');
            }
        });
        this.socket.on("playerMoved", (data) => {
            const op = this.otherPlayers[data.id];
            if (op) op.setPosition(data.pos.x, data.pos.y);
        });
        this.socket.on("playerStatUpdate", (data) => {
            const op = this.otherPlayers[data.id];
            if (op) {
                if (op.setStats) {
                    op.setStats(data.hp, data.maxHp, data.level, data.mp, data.maxMp);
                }
            }
        });
        this.socket.on("playerTitleUpdated", (data) => {
            const op = this.otherPlayers[data.id];
            if (op) {
                op.activeTitle = data.title;
                op.activeTitleColor = data.color;
                if (op.nameUI) {
                    op.nameUI.setTitle(data.title, data.color);
                }
            }
        });
        this.socket.on("playerDisconnected", (id) => this.removeOtherPlayer(id));

        // ===== トレード関連 =====
        this.socket.on("tradeRequestReceived", ({ fromId, fromName }) => {
            if (this.scene) {
                this.scene._pendingTradeFrom = { fromId, fromName };
                if (this.scene.tradeUI) {
                    this.scene.tradeUI.showTradeRequest(fromId, fromName);
                }
                this.scene.notificationUI?.show(
                    `🤝 ${fromName} からトレード申請！ [Y]承認 / [N]拒否`, 'info'
                );
            }
        });
        this.socket.on("tradeStarted", ({ partnerId, partnerName }) => {
            if (this.scene?.tradeUI) {
                this.scene.tradeUI.startSession(partnerId, partnerName);
            }
        });
        this.socket.on("tradeOfferUpdated", ({ offer }) => {
            if (this.scene?.tradeUI) {
                this.scene.tradeUI.onPartnerOffer(offer);
            }
        });
        this.socket.on("tradePartnerReady", () => {
            if (this.scene?.tradeUI) {
                this.scene.tradeUI.onPartnerReady();
            }
        });
        this.socket.on("tradeCompleted", ({ lostItems, gainedItems, lostGold, gainedGold }) => {
            if (this.scene?.tradeUI) {
                this.scene.tradeUI.onTradeComplete(lostItems, gainedItems, lostGold, gainedGold);
            }
        });
        this.socket.on("tradeCancelled", ({ reason }) => {
            if (this.scene?.tradeUI) {
                this.scene.tradeUI.closeSession(reason || 'トレードがキャンセルされました');
            }
        });
        this.socket.on("tradeDeclined", () => {
            this.scene?.notificationUI?.show('トレード申請が拒否されました', 'error');
        });

        // ===== 敵関連 =====
        this.socket.on("currentEnemies", (enemies) => enemies.forEach(e => this.spawnEnemyFromServer(e)));
        this.socket.on("enemySpawned", (data) => this.spawnEnemyFromServer(data));
        this.socket.on("enemyDefeated", (data) => {
            this.removeEnemyById(data.id);
            if (data.rewardEligible !== false && data.type && this.callbacks.onEnemyKilled) {
                this.callbacks.onEnemyKilled(data);
            }
        });
        this.socket.on("enemyMoved", (data) => {
            const e = this.enemies[data.id];
            if (e) {
                e.setPosition(data.x, data.y);
                if (data.phaseId) {
                    e.phaseId = data.phaseId;
                    e.phaseName = data.phaseName || data.phaseId;
                    e.phaseIndex = data.phaseIndex || 0;
                }
            }
        });
        this.socket.on("bossPhaseChanged", (data) => {
            const e = this.enemies[data.enemyId];
            if (e) {
                e.phaseId = data.phaseId;
                e.phaseName = data.phaseName || data.phaseId;
                e.phaseIndex = data.phaseIndex || 0;
            }
        });
        this.socket.on("enemyAttackTelegraph", (data) => {
            this.callbacks.onEnemyAttackTelegraph?.(data);
        });
        this.socket.on("enemyStatUpdate", (data) => {
            const e = this.enemies[data.id];
            if (e && e.active) {
                e.hp = data.hp;
                e.maxHp = data.maxHp;
            }
        });
        this.socket.on("combatResourceUpdate", (data) => {
            if (Number.isFinite(Number(data?.mp)) && this.scene?.player?.stats) {
                this.scene.player.stats.mp = Math.max(0, Math.min(this.scene.player.stats.maxMp, Number(data.mp)));
                this.scene.player.saveStats?.();
            }
        });
        this.socket.on("enemyStatusChanged", (data) => {
            const enemy = this.enemies[data.id];
            enemy?.setServerStatus?.(data);
        });

        // ===== サーバー側AI による攻撃 =====
        // サーバーのQ-Learning AIが攻撃範囲内に入ったと判断した場合に受信
        this.socket.on('enemyAttack', (data) => {
            const player = this.scene?.player;
            if (!player || !player.active) return;

            // 召喚獣が盾役として身代わりガードする判定
            const activeSummons = (this.scene?.activeSummons || []).filter(s => s && s.active);
            if (activeSummons.length > 0) {
                // プレイヤーの近く（280px以内）にいる最も近い召喚獣が身代わりに
                const nearestSummon = activeSummons.reduce((best, s) => {
                    const dist = Phaser.Math.Distance.Between(player.x, player.y, s.x, s.y);
                    if (dist <= 280 && (!best || dist < best.dist)) {
                        return { summon: s, dist };
                    }
                    return best;
                }, null);

                if (nearestSummon) {
                    const s = nearestSummon.summon;
                    showEnemyAttackEffect(this.scene, this.enemies[data.enemyId], s);
                    s.takeDamage(data.damage || 0);

                    // 身代わりエフェクト・テキスト
                    const shieldText = this.scene.add.text(s.x, s.y - 45, '🛡️ 召喚獣が身代わりガード！', {
                        fontSize: '12px',
                        color: '#38bdf8',
                        fontFamily: UI_FONT,
                        stroke: '#000',
                        strokeThickness: 3,
                    }).setOrigin(0.5);
                    this.scene.tweens.add({
                        targets: shieldText,
                        y: s.y - 80,
                        alpha: 0,
                        duration: 800,
                        onComplete: () => shieldText.destroy(),
                    });

                    console.log(`[NetworkManager] Summon intercepted enemyAttack from ${data.enemyType} for ${data.damage} dmg!`);
                    return; // プレイヤーへのダメージを完全遮断！
                }
            }

            // プレイヤーにダメージを与える
            if (player.takeDamage) {
                showEnemyAttackEffect(this.scene, this.enemies[data.enemyId], player);
                // 攻撃エフェクト（カメラシェイク）
                if (isCameraShakeEnabled(this.scene) && this.scene?.cameras?.main) {
                    this.scene.cameras.main.shake(50, 0.002);
                }
                // 状態異常（凍結・麻痺・毒）: サーバーが確率判定した結果を受け取って反映する
                const se = data.statusEffect;
                const effects = se ? {
                    freezeMs: se.type === 'freeze' ? se.duration : undefined,
                    paralyzeMs: se.type === 'paralyze' ? se.duration : undefined,
                    poisonMs: se.type === 'poison' ? se.duration : undefined,
                    poisonTick: se.type === 'poison' ? se.tickDamage : undefined,
                } : null;
                player.takeDamage(data.damage || 0, {
                    id: data.enemyId,
                    type: data.enemyType,
                    isServerManaged: true,
                }, effects);
                console.log(`[NetworkManager] enemyAttack from ${data.enemyType} (${data.enemyId}): ${data.damage} dmg`);
            }
        });

        // ===== AI 統計情報 =====
        this.socket.on('aiStats', (stats) => {
            if (this.callbacks.onAIStats) {
                this.callbacks.onAIStats(stats);
            }
        });


        // ===== 召喚獣関連 =====
        this.socket.on("summonUpdate", (data) => {
            if (this.callbacks.onSummonUpdate) {
                this.callbacks.onSummonUpdate(data);
            }
        });

        // ===== パーティー関連 =====
        this.socket.on("partyUpdate", (data) => {
            this.partyData = data || null;
            if (this.callbacks.onPartyUpdate) {
                this.callbacks.onPartyUpdate(data);
            }
        });

        this.socket.on("partyList", (data) => {
            this.partyList = Array.isArray(data) ? data : [];
            if (this.callbacks.onPartyList) this.callbacks.onPartyList(this.partyList);
        });

        this.socket.on("partyError", (message) => {
            if (this.callbacks.onPartyError) this.callbacks.onPartyError(message);
        });

        this.socket.on("partyActionResult", (data) => {
            if (!data?.ok && this.callbacks.onPartyError) this.callbacks.onPartyError(data.error || "パーティー操作に失敗しました");
        });

        this.socket.on("chatMessage", (data) => {
            this.chatMessages.push(data);
            if (this.chatMessages.length > 100) this.chatMessages.shift();
            if (this.callbacks.onChatMessage) this.callbacks.onChatMessage(data);
        });

        this.socket.on("partyInvited", (data) => {
            if (this.callbacks.onPartyInvited) {
                this.callbacks.onPartyInvited(data);
            }
        });

        this.socket.on("playerHealed", (data) => {
            if (this.callbacks.onHealed) {
                this.callbacks.onHealed(data);
            }
        });

        this.socket.on("playerBuffApplied", (data) => {
            if (this.callbacks.onBuffApplied) {
                this.callbacks.onBuffApplied(data);
            }
        });

        this.socket.on("adminAction", (data) => {
            if (this.callbacks.onAdminAction) {
                this.callbacks.onAdminAction(data);
            }
        });

        this.socket.on("playerSkillUsed", (data) => {
            if (this.callbacks.onSkillUsed) {
                this.callbacks.onSkillUsed(data);
            }
        });

        // ===== 無限の深淵（パーティー） =====
        const abyssEvents = {
            abyssPartyEntered: 'onAbyssPartyEntered',
            abyssPartyClosed: 'onAbyssPartyClosed',
            abyssRoomUpdate: 'onAbyssRoomUpdate',
            abyssStarted: 'onAbyssStarted',
            abyssFloorCleared: 'onAbyssFloorCleared',
            abyssFloorStarted: 'onAbyssFloorStarted',
            abyssBoonChosen: 'onAbyssBoonChosen',
            abyssRunInvalid: 'onAbyssRunInvalid'
        };
        Object.entries(abyssEvents).forEach(([event, callbackName]) => {
            this.socket.on(event, (data) => this.callbacks[callbackName]?.(data));
        });

        // ===== マップ変更 =====
        // サーバーからの mapChange イベントは存在しないため、このハンドラーは削除
        // マップ変更時は changeMap() を呼び出し、サーバーから currentPlayers が送られてくる
    }

    sceneReady() {
        if (!this.scene || !this.scene.sys || !this.scene.sys.isActive()) {
            console.warn('[NetworkManager] Scene still not active when sceneReady() called, will retry');
            // シーンがまだアクティブでない場合は、少し待ってから再試行
            if (this.scene && this.scene.time) {
                this.scene.time.delayedCall(100, () => {
                    if (this.scene && this.scene.sys && this.scene.sys.isActive()) {
                        this.sceneReady();
                    }
                });
            }
            return;
        }

        // pendingCurrentPlayers を処理（シーンがアクティブになった後に処理）
        if (this.pendingCurrentPlayers) {
            const players = this.pendingCurrentPlayers;
            this.pendingCurrentPlayers = null;
            this.handleCurrentPlayers(players);
        }

        // pendingPlayers を処理
        const playersToProcess = [...this.pendingPlayers];
        this.pendingPlayers = [];
        playersToProcess.forEach(p => {
            this.addOtherPlayer(p.id, p.x, p.y, p.hp, p.maxHp, p.level, p.mp, p.maxMp);
        });

        // pendingEnemies を処理
        const enemiesToProcess = [...this.pendingEnemies];
        this.pendingEnemies = [];
        enemiesToProcess.forEach(e => {
            this.spawnEnemyFromServer(e);
        });
    }

    // updateメソッドで定期的にキューイングされたプレイヤーをチェック
    checkPendingPlayers() {
        if (this.pendingPlayers.length > 0 && this.scene && this.scene.sys && this.scene.sys.isActive()) {
            const playersToProcess = [...this.pendingPlayers];
            this.pendingPlayers = [];
            playersToProcess.forEach(p => {
                this.addOtherPlayer(p.id, p.x, p.y, p.hp, p.maxHp, p.level, p.mp, p.maxMp);
            });
        }

        if (this.pendingCurrentPlayers && this.scene && this.scene.sys && this.scene.sys.isActive()) {
            const players = this.pendingCurrentPlayers;
            this.pendingCurrentPlayers = null;
            this.handleCurrentPlayers(players);
        }
    }

    handleCurrentPlayers(players) {
        // シーンがアクティブでない場合は、後で処理するために保存
        if (!this.scene || !this.scene.sys || !this.scene.sys.isActive()) {
            this.pendingCurrentPlayers = players;
            console.warn('[NetworkManager] Scene not active when handleCurrentPlayers called, will retry');
            return;
        }

        console.log('[NetworkManager] handleCurrentPlayers:', Object.keys(players).length, 'players');

        const currentIds = new Set(Object.keys(players).filter(id => id !== this.playerId));
        Object.keys(this.otherPlayers).forEach(id => {
            if (!currentIds.has(id)) this.removeOtherPlayer(id);
        });

        Object.keys(players).forEach(id => {
            if (id !== this.playerId) {
                const p = players[id];
                const other = this.addOtherPlayer(id, p.x, p.y, p.hp, p.maxHp, p.level, p.mp, p.maxMp);
                if (other) {
                    other.activeTitle = p.activeTitle || null;
                    other.activeTitleColor = p.activeTitleColor || '#ffff00';
                    if (other.nameUI) other.nameUI.setTitle(other.activeTitle, other.activeTitleColor);
                }
            }
        });
    }

    addOtherPlayer(id, x, y, hp = 100, maxHp = 100, level = 1, mp = 50, maxMp = 50) {
        console.log('[NetworkManager] addOtherPlayer called:', id, 'at', x, y, 'scene active:', this.scene?.sys?.isActive());
        if (!this.scene || !this.scene.sys || !this.scene.sys.isActive()) {
            this.pendingPlayers.push({ id, x, y, hp, maxHp, level, mp, maxMp });
            console.warn('[NetworkManager] Scene not active, queuing player:', id);
            return;
        }

        if (this.otherPlayers[id]) {
            const existing = this.otherPlayers[id];
            // 既存のスプライトが現在のシーンで有効かチェック
            if (existing.active && existing.scene === this.scene) {
                console.log('[NetworkManager] Player already exists and active, updating position:', id);
                existing.setPosition(x, y);
                if (existing.setStats) existing.setStats(hp, maxHp, level, mp, maxMp);
                return existing;
            } else {
                console.log('[NetworkManager] Existing player sprite is dead or from old scene, re-creating:', id);
                try { existing.destroy(); } catch (e) { }
                delete this.otherPlayers[id];
            }
        }

        console.log('[NetworkManager] Creating new player:', id);
        const other = new Player(this.scene, x, y, false);
        if (other.setStats) other.setStats(hp, maxHp, level, mp, maxMp);
        this.otherPlayers[id] = other;

        if (this.callbacks.onPlayerAdded) {
            try { this.callbacks.onPlayerAdded(id, x, y, hp, maxHp, level); } catch (e) { console.warn(e); }
        }

        console.log('[NetworkManager] Player created successfully:', id, 'total players:', Object.keys(this.otherPlayers).length);
        return other;
    }

    removeOtherPlayer(id) {
        const player = this.otherPlayers[id];
        if (!player) return;

        if (player.nameUI) try { player.nameUI.destroy(); } catch (e) { console.warn(e); }
        player.nameUI = null;

        if (this.callbacks.onPlayerRemoved) {
            try { this.callbacks.onPlayerRemoved(player); } catch (e) { console.warn(e); }
        }

        if (player.active && player.scene) try { player.destroy(); } catch (e) { console.warn(e); }

        delete this.otherPlayers[id];
    }

    clearAllOtherPlayers() {
        Object.keys(this.otherPlayers).forEach(id => this.removeOtherPlayer(id));
    }

    spawnEnemyFromServer(data) {
        console.log('[NetworkManager] spawnEnemyFromServer called:', data.id, 'scene active:', this.scene?.sys?.isActive());

        if (!this.scene || !this.scene.sys || !this.scene.sys.isActive()) {
            this.pendingEnemies.push(data);
            console.warn('[NetworkManager] Scene not active, queuing enemy:', data.id);
            return;
        }

        if (this.enemies[data.id]) {
            const existing = this.enemies[data.id];
            if (existing && existing.active) existing.setPosition(data.x, data.y);
            console.log('[NetworkManager] Enemy already exists, updated position:', data.id);
            return;
        }

        console.log('[NetworkManager] Creating new enemy via callback:', data.id);
        if (this.callbacks.onEnemySpawned) {
            const enemy = this.callbacks.onEnemySpawned(data);
            if (enemy) {
                this.enemies[data.id] = enemy;
                console.log('[NetworkManager] Enemy created successfully:', data.id, 'total enemies:', Object.keys(this.enemies).length);
            } else {
                console.warn('[NetworkManager] Enemy creation failed:', data.id);
            }
        } else {
            console.warn('[NetworkManager] No onEnemySpawned callback set!');
        }
    }

    removeEnemyById(id) {
        const e = this.enemies[id];
        if (!e) return;

        if (this.callbacks.onEnemyRemoved) try { this.callbacks.onEnemyRemoved(e); } catch (error) { console.warn(error); }
        if (e.active && e.scene) try { e.destroy(); } catch (error) { console.warn(error); }
        delete this.enemies[id];
    }

    clearAllEnemies() {
        Object.keys(this.enemies).forEach(id => this.removeEnemyById(id));
    }

    /**
     * マップを持たないシーン（無限の深淵の待機室など）に入る前の後片付け。
     * 前のマップのスプライトの参照を捨て、次のシーンの connect() が必ず mapChange を送るようにする
     * （参照が残ると、同じIDの敵が「既に居る」扱いで作られず見えなくなる）。
     */
    detachFromMap() {
        this.clearAllOtherPlayers();
        this.clearAllEnemies();
        this.pendingPlayers = [];
        this.pendingEnemies = [];
        this.pendingCurrentPlayers = null;
        this.currentMapKey = null;
        this._mapChanged = false;
    }

    sendPlayerPosition(x, y) { if (this.socket && this.socket.connected) this.socket.emit('playerMove', { x, y }); }
    sendPlayerStats(hp, maxHp, level, mp, maxMp, job) {
        if (this.socket && this.socket.connected) {
            this._lastSentStatsKey = [hp, maxHp, level, mp, maxMp, job].join('|');
            this.socket.emit('playerStatsUpdate', { hp, maxHp, level, mp, maxMp, job });
        }
    }

    /**
     * Current HP/MP/level of the local player, in the shape the server expects.
     * Only fields that exist are included, so the server keeps its previous values for the rest.
     */
    getLocalStatsPayload() {
        const s = this.scene.player?.stats;
        if (!s) return {};
        return {
            hp: s.hp, maxHp: s.maxHp, level: s.level, mp: s.mp, maxMp: s.maxMp, job: s.job,
            activeTitle: s.activeTitle || null,
            activeTitleColor: s.activeTitleColor || '#ffff00'
        };
    }

    /**
     * Send the local player's stats only if they changed since the last send.
     * Catches every HP/MP change (regen, potions, lifesteal, ...) without patching each call site.
     */
    syncLocalPlayerStats() {
        const p = this.getLocalStatsPayload();
        if (p.hp === undefined) return;
        const key = [p.hp, p.maxHp, p.level, p.mp, p.maxMp, p.job].join('|');
        if (key !== this._lastSentStatsKey) {
            this.sendPlayerStats(p.hp, p.maxHp, p.level, p.mp, p.maxMp, p.job);
        }
    }
    sendSummonUpdate(data) { if (this.socket && this.socket.connected) this.socket.emit('summonUpdate', data); }
    changeMap(mapKey, x, y) {
        if (this.socket && this.socket.connected) {
            console.log('[NetworkManager] Changing map from', this.currentMapKey, 'to', mapKey);
            this.clearAllOtherPlayers();
            this.currentMapKey = mapKey;
            this._mapChanged = true;
            this.socket.emit('mapChange', { mapKey, x, y, ...this.getLocalStatsPayload() });
        }
    }
    notifyEnemyDefeat(enemyId) { if (this.socket && this.socket.connected) this.socket.emit('enemyDefeat', { id: enemyId }); }
    // クエスト用ボス（boss_spawnレイヤー）をサーバー側で出現させるよう要求する。
    // サーバー管理の敵になるため、マップにいる全員に同じ個体が見え、撃破も共有される。
    requestBossSpawn() { if (this.socket && this.socket.connected) this.socket.emit('requestBossSpawn'); }
    sendEnemyHit(enemyId, damage, effects = null) {
        if (this.socket && this.socket.connected) this.socket.emit('enemyHit', { id: enemyId, damage, ...(effects || {}) });
    }
    requestAIStats() { if (this.socket && this.socket.connected) this.socket.emit('getAIStats'); }

    // 無限の深淵（パーティー）。サーバーの返事（ack）を待つものは Promise で返す
    emitWithAck(event, payload = {}, timeoutMs = 5000) {
        return new Promise(resolve => {
            if (!this.socket || !this.socket.connected) {
                resolve({ ok: false, error: 'サーバーに接続されていません' });
                return;
            }
            const timer = setTimeout(() => resolve({ ok: false, error: 'サーバーから応答がありません' }), timeoutMs);
            this.socket.emit(event, payload, (res) => {
                clearTimeout(timer);
                resolve(res || { ok: false });
            });
        });
    }
    abyssEnter() { return this.emitWithAck('abyssEnter'); }
    abyssLeave() { return this.emitWithAck('abyssLeave'); }
    abyssStart() { return this.emitWithAck('abyssStart'); }
    abyssSync() { return this.emitWithAck('abyssSync'); }
    abyssAdvance(floor) { if (this.socket && this.socket.connected) this.socket.emit('abyssAdvance', { floor }); }
    abyssChooseBoon(boonId) { return this.emitWithAck('abyssChooseBoon', { boonId }); }

    // パーティー系
    inviteToParty(targetId) {
        console.log('[NetworkManager] inviteToParty:', targetId);
        if (this.socket && this.socket.connected) this.socket.emit('partyInvite', { targetId });
    }
    createParty(name, password = '') {
        if (this.socket && this.socket.connected) this.socket.emit('partyCreate', { name, password });
    }
    requestPartyList() {
        if (this.socket && this.socket.connected) this.socket.emit('partyListRequest');
    }
    joinParty(partyId, password = '') {
        console.log('[NetworkManager] joinParty:', partyId);
        if (this.socket && this.socket.connected) this.socket.emit('partyJoin', { partyId, password });
    }
    leaveParty() {
        console.log('[NetworkManager] leaveParty');
        if (this.socket && this.socket.connected) this.socket.emit('partyLeave');
    }
    kickFromParty(targetId) { if (this.socket && this.socket.connected) this.socket.emit('partyKick', { targetId }); }
    sendChat(channel, text) { if (this.socket && this.socket.connected) this.socket.emit('chatMessage', { channel, text }); }
    healPlayer(targetId, amount) { if (this.socket && this.socket.connected) this.socket.emit('playerHeal', { targetId, amount }); }
    sendBuff(targetId, type, value, duration) { if (this.socket && this.socket.connected) this.socket.emit('playerBuff', { targetId, type, value, duration }); }
    sendAdminAction(targetId, action, payload = {}, password = '') { if (this.socket && this.socket.connected) this.socket.emit('adminAction', { targetId, action, payload, password }); }
    isPartyMember(id) {
        if (!id) return false;
        if (id === this.getPlayerId()) return true;
        if (!this.partyData?.members) return false;
        return this.partyData.members.some(m => m.id === id);
    }
    // 挑発・引き寄せ・煙幕など、サーバーが持つ敵の挙動に影響するスキル効果を通知する
    sendAreaEffect(payload) { if (this.socket && this.socket.connected) this.socket.emit('playerAreaEffect', payload); }
    // aimX/aimY: スキルを撃った向き（単位ベクトル。縦・斜めを含む）。相手の画面の演出の向きに使う
    sendSkillUse(skillId, x, y, direction, aimX, aimY) { if (this.socket && this.socket.connected) this.socket.emit('playerSkill', { skillId, x, y, direction, aimX, aimY }); }
    sendTitleUpdate(title, color) { if (this.socket && this.socket.connected) this.socket.emit('playerTitleUpdate', { title, color }); }

    // ===== トレード関連 =====
    sendTradeRequest(targetId) { if (this.socket && this.socket.connected) this.socket.emit('tradeRequest', { targetId }); }
    sendTradeAccept(targetId) { if (this.socket && this.socket.connected) this.socket.emit('tradeAccept', { targetId }); }
    sendTradeDecline(targetId) { if (this.socket && this.socket.connected) this.socket.emit('tradeDecline', { targetId }); }
    sendTradeOffer(targetId, offer) { if (this.socket && this.socket.connected) this.socket.emit('tradeOffer', { targetId, offer }); }
    sendTradeConfirm(targetId) { if (this.socket && this.socket.connected) this.socket.emit('tradeConfirm', { targetId }); }
    sendTradeCancel(targetId) { if (this.socket && this.socket.connected) this.socket.emit('tradeCancel', { targetId }); }

    setCallback(name, callback) { if (this.callbacks.hasOwnProperty(name)) this.callbacks[name] = callback; }

    updateRemotePlayers() { Object.values(this.otherPlayers).forEach(op => { if (op && op.active && op.updateRemotePosition) op.updateRemotePosition(); }); }
    updateEnemies(time, delta) { Object.values(this.enemies).forEach(e => { if (e && e.active) e.update(time, delta); }); }

    disconnect() {
        if (this.socket) { this.socket.removeAllListeners(); this.socket.disconnect(); this.socket = null; }
        this.clearAllOtherPlayers();
        Object.keys(this.enemies).forEach(id => this.removeEnemyById(id));
    }

    getSocket() { return this.socket; }
    getSocketId() { return this.playerId; }
    getPlayerId() { return this.playerId; }
    getOtherPlayers() { return this.otherPlayers; }
    getEnemies() { return this.enemies; }
    getCurrentMapKey() { return this.currentMapKey; }
    isMapChanged() { return this._mapChanged === true; }
}
