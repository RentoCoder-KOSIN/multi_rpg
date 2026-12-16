import { UI_FONT } from '../../fontConfig.js';
import { getEnemyDisplayName } from '../../data/enemyStats.js';
// Server-event handlers for game scenes. Registered once per scene in create().
import { SKILLS } from '../../data/skills.js';
import { areEffectsEnabled, isPartyEffectsEnabled } from '../../utils/effectsSettings.js';
import { onEnemyKill } from '../../systems/achievementTracker.js';
import { recordMonsterEncounter } from '../../systems/monsterCodex.js';
import { addOtherPlayer, spawnEnemyFromServer } from '../../systems/entitySetup.js';
import { applySkillEffect, showHitEffect } from '../../systems/skillEffects.js';
import { startSkillZone, isZoneSkill } from '../../systems/zones.js';
import { handleSummonUpdate } from '../../systems/summons.js';
import { applyBuffVisual } from '../../systems/buffVisuals.js';
import { applyAdminAction } from '../../ui/AdminUI.js';
import { ITEMS } from '../../data/items.js';
import { rollRandomOptions } from '../../data/randomOptions.js';
import { showAbyssInvite, closeAbyssInvite } from '../../systems/abyssInvite.js';
import { leaveAbyss } from '../../systems/abyssEntry.js';
import { showBossAttackTelegraph } from '../../systems/bossTelegraph.js';

/**
 * Register every NetworkManager callback the game scene reacts to.
 * @param {Phaser.Scene} scene
 */
export function registerNetworkCallbacks(scene) {
    const net = scene.networkManager;

    // マップ移動の最中（旧シーンが shutdown した後、新シーンの create 前）にも、通信イベントは届く。
    // NetworkManager は旧シーンのコールバックを保持したままなので、そのまま実行すると
    // 破棄済みの Text / UI を更新して "Cannot read properties of null (reading 'cut')" になる。
    // 旧シーンのUIを触るコールバックは、シーンが生きている間だけ実行する。
    const isLive = () => !!scene.sys?.settings && scene.sys.settings.status < Phaser.Scenes.SHUTDOWN;
    const whenLive = (fn) => (...args) => (isLive() ? fn(...args) : undefined);

    net.setCallback('onPlayerAdded', whenLive((id, px, py) => addOtherPlayer(scene, id, px, py)));
    net.setCallback('onEnemySpawned', whenLive((enemyData) => {
        return spawnEnemyFromServer(scene, enemyData);
    }));
    net.setCallback('onEnemyKilled', (enemyData) => handleEnemyKilled(scene, enemyData));
    net.setCallback('onEnemyAttackTelegraph', whenLive((data) => showBossAttackTelegraph(scene, data)));
    net.setCallback('onSummonUpdate', whenLive((data) => handleSummonUpdate(scene, data)));

    net.setCallback('onPartyUpdate', whenLive((data) => {
        if (scene.partyUI) scene.partyUI.updatePartyData(data);
        if (scene.partyHUD) scene.partyHUD.updatePartyData(data);
    }));
    net.setCallback('onPartyInvited', (data) => {
        const accept = confirm(`${data.fromName} から「${data.partyName || "Party"}」へ招待されました。参加しますか？`);
        if (accept) {
            const password = data.hasPassword ? prompt("パスワード:", "") : "";
            if (password !== null) net.joinParty(data.partyId, password);
        }
    });
    net.setCallback('onPartyList', whenLive((list) => scene.partyUI?.updatePartyList(list)));
    net.setCallback('onPartyError', whenLive((message) => scene.notificationUI?.show(message, 'error')));
    net.setCallback('onChatMessage', whenLive((data) => {
        scene.chatUI?.addMessage(data);
    }));

    // 無限の深淵（パーティー）。階層の進行は scene.abyssManager（深淵のマップだけに存在）が処理する
    net.setCallback('onAbyssPartyEntered', (data) => showAbyssInvite(scene, data));
    net.setCallback('onAbyssPartyClosed', (data) => closeAbyssInvite(net, data));
    net.setCallback('onAbyssRoomUpdate', (data) => scene.abyssManager?.handleRoomUpdate(data));
    net.setCallback('onAbyssStarted', () => { /* 待機室でだけ使う */ });
    net.setCallback('onAbyssFloorCleared', (data) => scene.abyssManager?.handleFloorCleared(data));
    net.setCallback('onAbyssFloorStarted', (data) => scene.abyssManager?.handleFloorStarted(data));
    net.setCallback('onAbyssBoonChosen', (data) => scene.abyssManager?.handleBoonChosen(data));
    net.setCallback('onAbyssRunInvalid', (data) => {
        leaveAbyss(scene, `🌀 ${data?.error || '無限の深淵に参加できませんでした'}`);
    });

    net.setCallback('onHealed', whenLive((data) => handleHealed(scene, data)));
    net.setCallback('onBuffApplied', whenLive((data) => handleBuffApplied(scene, data)));
    net.setCallback('onAdminAction', whenLive((data) => applyAdminAction(scene, data)));

    net.setCallback('onSkillUsed', whenLive((data) => {
        const { id, skillId } = data;

        // 1. パーティ間のみエフェクトを共有（パーティメンバーでなければ表示しない）
        if (!net.isPartyMember(id)) {
            return;
        }

        // 1.5 円形ゾーン（結界など）は効果そのものなので、演出設定に関わらず展開する。
        //     円の描画だけ、エフェクト設定に従う
        if (isZoneSkill(skillId) && Number.isFinite(Number(data.x)) && Number.isFinite(Number(data.y))) {
            startSkillZone(scene, skillId, Number(data.x), Number(data.y), {
                visual: isPartyEffectsEnabled(scene) && areEffectsEnabled(scene)
            });
        }

        // 2. 設定でパーティエフェクト共有がONになっているか確認
        if (!isPartyEffectsEnabled(scene)) {
            return;
        }

        // 3. 全体エフェクトが有効か確認
        if (!areEffectsEnabled(scene)) {
            return;
        }

        // Play the effect on the remote player who cast it
        const otherPlayer = net.getOtherPlayers()[id];
        if (otherPlayer && otherPlayer.active) {
            // 撃った側の向き（縦・斜めを含む）で演出する。古いクライアントは aimX/aimY が無いので左右だけで代用
            const ax = Number(data.aimX), ay = Number(data.aimY);
            const al = Math.hypot(ax, ay);
            if (al > 0 && Number.isFinite(al)) {
                otherPlayer.facingVec = { x: ax / al, y: ay / al };
                if (Math.abs(ax / al) > 0.01) otherPlayer.facingDirection = ax > 0 ? 1 : -1;
            }
            applySkillEffect(scene, skillId, otherPlayer, true);
        }
    }));
}

// Rewards are already split among the party by the server, so grant whatever we receive
function handleEnemyKilled(scene, enemyData) {
    // クエスト更新で例外が出ても、経験値・ゴールド・ドロップの付与は止めない
    try {
        if (scene.questManager) scene.questManager.onEnemyKilled(enemyData.type);
    } catch (e) {
        console.warn('[handleEnemyKilled] quest update failed:', e);
    }

    if (scene.player && scene.player.active) {
        const exp = enemyData.exp || 0;
        const gold = enemyData.gold || 0;
        const drops = enemyData.drops || [];

        // Keep codex bookkeeping from interrupting server-authoritative rewards.
        // This also makes a stale/partially updated client bundle recover cleanly.
        try {
            recordMonsterEncounter(scene.player, enemyData.type, { defeated: true, drops });
        } catch (e) {
            console.warn('[handleEnemyKilled] monster codex update failed:', e);
        }
        onEnemyKill(scene.player);

        if (exp > 0) scene.player.gainExp(exp, enemyData.level);
        if (gold > 0) scene.player.gainGold(gold);

        drops.forEach(itemId => {
            const item = ITEMS[itemId];
            if (item && (item.type === 'weapon' || item.type === 'armor' || item.type === 'accessory')) {
                const rolled = rollRandomOptions(item.type, enemyData.level || 1);
                scene.player.addItem(itemId, 1, enemyData.level, rolled);
            } else {
                scene.player.addItem(itemId);
            }
        });
    }

    if (scene.sys?.settings && scene.sys.settings.status < Phaser.Scenes.SHUTDOWN) showRewardToast(scene, enemyData);
}

function showRewardToast(scene, data) {
    if (!Number.isFinite(Number(data?.x)) || !Number.isFinite(Number(data?.y))) return;
    const rewards = [];
    if (data.exp > 0) rewards.push(`EXP +${data.exp}`);
    if (data.gold > 0) rewards.push(`GOLD +${data.gold}`);
    (data.drops || []).forEach(id => {
        if (ITEMS[id]) rewards.push(`✦ ${ITEMS[id].name}`);
    });
    if (rewards.length === 0) return;

    const x = Number(data.x);
    const y = Number(data.y);
    const title = getEnemyDisplayName(data.type);
    const text = scene.add.text(x, y - 70, `${title} 撃破\n${rewards.join('  ·  ')}`, {
        fontFamily: UI_FONT, fontSize: '12px', color: '#ffe6a3',
        stroke: '#24121a', strokeThickness: 4, align: 'center',
        wordWrap: { width: 240, useAdvancedWrap: true }
    }).setOrigin(0.5).setDepth(y + 180);
    scene.tweens.add({
        targets: text,
        y: y - 112,
        alpha: 0,
        duration: 1500,
        ease: 'Cubic.easeOut',
        onComplete: () => text.destroy()
    });
}

function handleHealed(scene, data) {
    const player = scene.player;
    if (!player || !player.active) return;

    const amount = data.amount;
    player.stats.hp = Math.min(player.stats.maxHp, player.stats.hp + amount);
    player.saveStats();
    scene.networkManager.sendPlayerStats(player.stats.hp, player.stats.maxHp);

    floatText(scene, player, `+${amount}`, '#00ff00', { fontSize: '14px', offsetY: -40, riseTo: -80, duration: 800 });
    showHitEffect(scene, player.x, player.y, 0x00ff00);
}

function handleBuffApplied(scene, data) {
    const { type, value, duration, fromId } = data;
    console.log(`[Buff] Applied ${type} +${value} for ${duration}ms from ${fromId}`);

    const player = scene.player;
    if (!player || !player.active) return;

    // 自分に自分でバフをかけた場合、サーバーが自分自身にもこのイベントを
    // エコーで送り返してくる（playerBuff → targetSocket=自分）。
    // giveBuff() 側で既にローカル適用・アイコン表示を済ませているので、
    // ここで再適用すると効果が二重にかかってしまう。fromId === 自分IDの
    // ときはこのエコーとみなしてスキップする。
    const myId = scene.networkManager.getPlayerId();
    if (fromId === myId) return;

    if (type === 'summon_power_up') {
        applySummonPowerUp(scene, value, duration);
    } else {
        // applyBuff / updateBuffs が効果時間と解除を一元管理する。
        // stats を直接書き換えると、装備再計算時や重ね掛けで値がずれる。
        player.applyBuff(type, value, duration);
    }

    // バフをかけた側の画面には giveBuff() 経由でアイコンが出ていたが、
    // かけられた側（自分の画面）にはこれまで一切表示されていなかったバグを修正。
    // ここで自分のプレイヤーに対して同じ見た目のアイコンを出す。
    applyBuffVisual(scene, player, type, value, duration);
}

// Buff relayed through the player: strengthens all of our active summons for a while
function applySummonPowerUp(scene, value, duration) {
    const summons = (scene.activeSummons || []).filter(s => s && s.active);
    if (summons.length === 0) return;

    summons.forEach(summon => {
        summon.atk += value;
        summon.speed += 50;
        const originalScale = summon.scale;
        summon.setScale(originalScale * 1.5);

        floatText(scene, summon, 'SUMMON POWER UP!', '#9370db');

        scene.time.delayedCall(duration, () => {
            if (summon.active) {
                summon.atk -= value;
                summon.speed -= 50;
                summon.setScale(originalScale);
            }
        });
    });
}

// Text that floats up from a game object and fades out
function floatText(scene, target, message, color, { fontSize = '10px', offsetY = -50, riseTo = -80, duration = 1000 } = {}) {
    const text = scene.add.text(target.x, target.y + offsetY, message, {
        fontSize, color, fontFamily: UI_FONT
    }).setOrigin(0.5);
    scene.tweens.add({ targets: text, y: target.y + riseTo, alpha: 0, duration, onComplete: () => text.destroy() });
}
