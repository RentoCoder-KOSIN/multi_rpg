import { UI_FONT } from '../fontConfig.js';
import { getEnemyStats, getEnemyDisplayName } from '../data/enemyStats.js';
import { getEnemySizeConfig, getEnemySpriteBounds } from '../data/enemySize.js';
import EnemyAI from '../ai/EnemyAI.js';
import { ENEMY_AI_CONFIG } from '../config.js';
import { getLevelDiffMultiplier } from '../utils/levelScaling.js';
import { areEffectsEnabled, isCameraShakeEnabled } from '../utils/effectsSettings.js';
import { showDamageNumber } from '../utils/damagePopup.js';
import { ELEMENT_INFO } from '../data/elements.js';

export default class Enemy extends Phaser.Physics.Arcade.Sprite {
    constructor(scene, x, y, texture, type, id = null, spawnId = null, socket = null, serverData = {}) {
        super(scene, x, y, texture);

        this.type = type;
        this.id = id;
        this.spawnId = spawnId;
        this.socket = socket;
        this.isServerManaged = !!socket; // サーバー管理の敵かどうか

        scene.add.existing(this);
        scene.physics.add.existing(this);

        this.setCollideWorldBounds(true);
        this.speed = 50;
        this.direction = new Phaser.Math.Vector2(0, 0);

        // 初期スポーン位置を記録（リスポーン用）
        this.spawnX = x;
        this.spawnY = y;
        this.respawnDelay = 3000; // ms（ローカルスポーン用のデフォルト）

        // スキル用のクールダウン・バフ管理
        this.skillCooldowns = {}; // { skillName: timestamp }
        this.activeBuffs = {}; // { buffName: { value, endTime } }

        // サーバー管理の敵用の位置補間
        if (this.isServerManaged) {
            this.targetX = x;
            this.targetY = y;
            this.lerpSpeed = 0.3;
        }

        // サーバー管理の敵の場合は、クライアント側のランダム移動を無効化
        // サーバー側で位置が管理されるため
        if (!this.isServerManaged) {
            this.moveEvent = scene.time.addEvent({
                delay: 2000,
                callback: () => this.changeDirection(),
                loop: true
            });
        }

        // 敵のステータスデータを取得
        const stats = getEnemyStats(type);
        this.level = serverData.level || stats.level || 1;
        this.maxHp = serverData.maxHp || serverData.hp || stats.hp;
        this.hp = serverData.hp || this.maxHp;
        this.atk = serverData.atk || stats.atk;
        this.def = serverData.def ?? stats.def ?? 0;
        this.expValue = serverData.exp || stats.exp;
        this.goldValue = serverData.gold || stats.gold;
        // 属性（火・水・雷・風・土・光・闇）。武器属性との相性判定や、
        // プレイヤー防具属性との相性判定（敵の攻撃属性として）に使う
        this.element = serverData.element || stats.element || null;
        this.phaseId = serverData.bossPhaseId || 'phase_1';
        this.phaseName = serverData.bossPhaseName || '戦闘中';
        this.phaseIndex = serverData.bossPhaseIndex || 0;
        this.serverStatus = null;
        this.statusLabel = null;

        // 敵AI設定
        this.detectRange = 180; // プレイヤー検出範囲（遠くから寄ってこないように調整）
        this.attackRange = 60; // 攻撃範囲
        this.attackCooldown = 1000; // 攻撃クールダウン（ms）
        this.lastAttackTime = 0;
        // サーバー管理の敵（isServerManaged）は、update() 内で位置補間して
        // return するだけで this.ai.update() を一切呼んでいない（下のupdate()参照）。
        // つまりクライアント側のQ学習AIを生成しても、移動・攻撃の意思決定には
        // 何も使われない。それにもかかわらず以前はここで isServerManaged を
        // 見ずに毎回フルのEnemyAI（Q学習エージェント＋localStorageからのモデル
        // 読み込み＋'aiSharedUpdate' ソケットリスナー登録）を作っていた。
        // このリスナーは敵が死んでも解除されないため、敵が復活するたびに
        // 際限なく積み重なっていき、以後の復活のたびに蓄積した全リスナーが
        // 学習データ(JSON)のパースを行う羽目になる。プレイするほど、特に
        // 敵の復活のたびにラグが酷くなっていた原因はこれ。
        // サーバー管理の敵には最初からAIを作らないようにして解消する。
        this.isAIEnabled = ENEMY_AI_CONFIG.enabled && !this.isServerManaged; // グローバルAI設定から初期化

        // AIが有効な場合は初期化
        if (this.isAIEnabled) {
            this.ai = new EnemyAI(this, {
                enabled: true,
                isTraining: ENEMY_AI_CONFIG.trainingEnabled,
                actionInterval: 200 // より頻繁に行動選択（AI学習を加速）
            });
            console.log(`✅ [Enemy AI] ${type} 敵生成 - AI有効`);
            console.log(`   検出範囲: ${this.detectRange}px | 攻撃範囲: ${this.attackRange}px`);
            console.log(`   学習モード: ${ENEMY_AI_CONFIG.trainingEnabled ? 'ON' : 'OFF'}`);
        } else {
            console.log(`⚠️  [Enemy] ${type} 敵生成 - デフォルト動作（AI無効）`);
        }

        // 体力ゲージの作成
        this.createHealthBar();

        // 名前ラベルの作成
        this.createNameLabel();

        // 敵の種類に応じたサイズと当たり判定の調整
        this.adjustSizeAndHitbox();

        // 初期の頭上位置にHPバーと名前タグを即座に配置
        this.updateHealthBar();

        this.on('destroy', () => {
            if (this.hpBar) this.hpBar.destroy();
            if (this.hpBarBg) this.hpBarBg.destroy();
            if (this.nameText) this.nameText.destroy();
        });
    }

    createNameLabel() {
        const displayName = getEnemyDisplayName(this.type);
        // 属性があれば名前の横に表示（例: Lv.1 スライム 💧水）
        const elInfo = this.element ? ELEMENT_INFO[this.element] : null;
        const elTag = elInfo ? ` ${elInfo.icon}${elInfo.name}` : '';
        const isBoss = this.isBossSize();
        const prefix = isBoss ? '👑 【BOSS】 ' : '';
        const label = `${prefix}Lv.${this.level} ${displayName}${elTag}`;

        this.nameText = this.scene.add.text(0, 0, label, {
            fontSize: isBoss ? '13px' : '11px',
            color: isBoss ? '#ffd700' : '#ffffff',
            fontFamily: UI_FONT,
            stroke: isBoss ? '#8b0000' : '#000000',
            strokeThickness: isBoss ? 3 : 2
        }).setOrigin(0.5).setDepth(12);
    }

    adjustSizeAndHitbox() {
        const stats = getEnemyStats(this.type);
        const texture = this.scene.textures.get(this.texture.key);
        const source = texture.getSourceImage();
        const baseWidth = source ? source.width : 480;
        const baseHeight = source ? source.height : 480;

        // 画像の実描画領域（余白を除いたバウンディングボックス）
        const spriteBounds = getEnemySpriteBounds(stats?.sprite) || {
            width: baseWidth, height: baseHeight,
            minX: 0, maxX: baseWidth, minY: 0, maxY: baseHeight,
            w: baseWidth, h: baseHeight
        };
        this.spriteBounds = spriteBounds;

        const sizeConfig = getEnemySizeConfig(this.type);
        const targetHeight = sizeConfig.targetHeight;

        // 実コンテンツ高さを基準に均等スケールを計算（アスペクト比維持）
        const scale = targetHeight / spriteBounds.h;
        this.setScale(scale, scale);

        // 当たり判定（ボディ）は実コンテンツ領域の中央・足元にフィットさせる
        const bodyWidth = Math.round(spriteBounds.w * 0.72);
        const bodyHeight = Math.round(spriteBounds.h * 0.75);

        this.body.setSize(bodyWidth, bodyHeight);

        // オフセット（テクスチャローカル座標）
        // 横はコンテンツ中央、縦は接地感が出るようやや足元寄りに配置
        const offsetX = Math.round(spriteBounds.minX + (spriteBounds.w - bodyWidth) / 2);
        const offsetY = Math.round(spriteBounds.minY + (spriteBounds.h - bodyHeight) * 0.85);

        this.body.setOffset(offsetX, offsetY);
        this.attackRange = sizeConfig.attackRange;
    }

    // マップボス（size:'boss'。type名は 'boss' とは限らない: forest_boss, swamp_boss, dragon_boss ...）か
    isBossSize() {
        return getEnemyStats(this.type)?.size === 'boss';
    }

    createHealthBar() {
        const sizeConfig = getEnemySizeConfig(this.type);
        const barWidth = sizeConfig.barWidth;
        const barHeight = sizeConfig.barHeight;
        this.hpBarBg = this.scene.add.rectangle(0, 0, barWidth, barHeight, 0x000000, 0.8);
        this.hpBarBg.setDepth(10);
        this.hpBar = this.scene.add.rectangle(0, 0, barWidth, barHeight, 0x00ff00, 1);
        this.hpBar.setDepth(11);
    }

    updateHealthBar() {
        if (!this.hpBar || !this.hpBarBg) return;

        const source = this.texture.getSourceImage();
        const baseHeight = source ? source.height : 480;
        const spriteBounds = this.spriteBounds || { minY: 0 };

        // 実コンテンツの上端（頭頂部）の画面Y座標
        const topY = this.y + (spriteBounds.minY - baseHeight / 2) * this.scaleY - 10;
        const x = this.x;

        this.hpBarBg.setPosition(x, topY);
        this.hpBar.setPosition(x, topY);
        this.hpBarBg.setDepth(this.y + 10);
        this.hpBar.setDepth(this.y + 11);
        if (this.nameText) this.nameText.setDepth(this.y + 12);

        if (this.nameText) {
            this.nameText.setPosition(x, topY - (this.isBossSize() ? 15 : 11));
            this.nameText.setVisible(this.active);
        }

        if (this.serverStatus && this.serverStatus.endTime <= Date.now()) this.serverStatus = null;
        if (this.statusLabel) {
            this.statusLabel.setVisible(this.active && !!this.serverStatus);
            if (this.serverStatus) {
                const remaining = Math.max(0, (this.serverStatus.endTime - Date.now()) / 1000);
                const labels = { freeze: '❄ 凍結', paralyze: '⚡ 麻痺', poison: '☠ 毒', resist: '耐性中' };
                this.statusLabel.setText(`${labels[this.serverStatus.type] || '状態異常'} ${remaining.toFixed(1)}s`);
                this.statusLabel.setPosition(x, topY - (this.isBossSize() ? 34 : 28));
                this.statusLabel.setDepth(this.y + 13);
            }
        }

        const sizeConfig = getEnemySizeConfig(this.type);
        const percent = Math.max(0, this.hp / this.maxHp);
        this.hpBar.width = sizeConfig.barWidth * percent;

        // 色を体力に合わせて変更
        if (percent < 0.3) this.hpBar.setFillStyle(0xff0000);
        else if (percent < 0.6) this.hpBar.setFillStyle(0xffff00);
        else this.hpBar.setFillStyle(0x00ff00);

        this.hpBarBg.setVisible(this.active);
        this.hpBar.setVisible(this.active);
    }

    takeDamage(amount, attacker, effects = null, hitInfo = null, combatMeta = null) {
        if (!this.active) return;

        // サーバー管理の敵の場合は、サーバーに通知（凍結や状態異常も一緒に送る）
        if (this.isServerManaged && this.socket && this.id) {
            const payload = { id: this.id, damage: amount, ...(effects || {}), ...(combatMeta || {}) };
            this.socket.emit('enemyHit', payload);
        }

        // Server-managed enemies may show predicted damage, but only the server
        // can remove them. Keep one visible HP until the authoritative defeat event.
        this.hp = this.isServerManaged
            ? Math.max(1, this.hp - amount)
            : this.hp - amount;

        // ダメージ数値の表示（属性が付いていればその色、相性が良い/悪いなら背景エフェクト）
        showDamageNumber(this.scene, this.x, this.y, amount, hitInfo || {});

        if (!this.isServerManaged && this.hp <= 0) {
            // ゴールドドロップのビジュアルエフェクトは維持したいが、
            // サーバーからの確定値（goldValue）を使用するように考慮
            this.die();
        } else {
            this.updateHealthBar();
        }
    }

    setServerStatus(data) {
        if (!this.isServerManaged || !data) return;
        if (data.applied && data.type && data.endTime > Date.now()) {
            this.serverStatus = { type: data.type, endTime: data.endTime };
        } else if (data.resisted) {
            const activeType = data.type && data.endTime > Date.now() ? data.type : 'resist';
            const endTime = activeType === 'resist'
                ? Math.max(Date.now() + 500, Number(data.resistUntil) || 0)
                : Number(data.endTime);
            this.serverStatus = { type: activeType, endTime };
        }
        if (this.serverStatus && !this.statusLabel) {
            this.statusLabel = this.scene.add.text(this.x, this.y - 40, '', {
                fontSize: '10px', fontFamily: UI_FONT, color: '#bfeaff',
                stroke: '#101018', strokeThickness: 3,
            }).setOrigin(0.5).setDepth(20);
            this.on('destroy', () => this.statusLabel?.destroy());
        }
    }

    changeDirection() {
        this.direction.x = Phaser.Math.Between(-1, 1);
        this.direction.y = Phaser.Math.Between(-1, 1);
        this.direction.normalize();
    }

    update(time = this.scene.time.now) {
        this.setDepth(this.y);
        this.updateHealthBar();

        // サーバー管理の敵の場合は、位置補間を更新
        if (this.isServerManaged) {
            this.updateRemotePosition();
            return;
        }

        // この時刻がない場合（Phaser の update 呼び出しでない）、時刻を取得
        if (typeof time !== 'number' || !time) {
            time = this.scene.time.now;
        }

        // AIが有効な場合はAIを更新
        if (this.ai && this.isAIEnabled) {
            this.ai.update(time, 0);
        } else {
            // AIが無効な場合は単純な追跡ロジック
            this.defaultBehavior(time);
        }
    }

    /**
         * AIが無効な場合のデフォルト動作：プレイヤーを追跡して攻撃【改善・復元版】
         */
        /**
     * 敵の攻撃対象（プレイヤーまたは召喚獣）をヘイトを考慮して選定する
     * 召喚獣はヘイト倍率（hateMultiplier）を持つため、プレイヤーより優先して狙われる
     */
    findTarget() {
        const player = this.scene.player;
        let candidates = [];

        // プレイヤー（挑発中はヘイト倍率を10倍にして最優先ターゲット化）
        if (player && player.active) {
            const dist = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
            const isTaunting = player.tauntEndTime && player.tauntEndTime > Date.now();
            const playerHate = isTaunting ? 10.0 : 1.0;
            candidates.push({
                target: player,
                effectiveDist: dist / playerHate,
                realDist: dist,
                isSummon: false
            });
        }

        // 召喚獣（ヘイト倍率で実質距離を短縮評価し、優先的にターゲット）
        const summons = (this.scene.activeSummons || []).filter(s => s && s.active);
        summons.forEach(s => {
            const dist = Phaser.Math.Distance.Between(this.x, this.y, s.x, s.y);
            const hateMult = s.hateMultiplier || 2.5;
            candidates.push({
                target: s,
                effectiveDist: dist / hateMult,
                realDist: dist,
                isSummon: true
            });
        });

        if (candidates.length === 0) return null;

        // effectiveDistが最も小さいターゲットを選択
        candidates.sort((a, b) => a.effectiveDist - b.effectiveDist);
        return candidates[0];
    }

    defaultBehavior(time) {
        const targetInfo = this.findTarget();
        if (!targetInfo) {
            this.setVelocity(this.direction.x * this.speed, this.direction.y * this.speed);
            return;
        }

        const target = targetInfo.target;
        const distance = targetInfo.realDist;

        if (distance < this.detectRange) {
            // 攻撃範囲内にいる場合
            if (distance < this.attackRange) {
                // 攻撃を試みる
                this.attemptAttack(time, target);

                // 攻撃クールダウン中であっても、固まらずにプレイヤーへ向かって微速進行・押す動作を入れる
                if (time - this.lastAttackTime < this.attackCooldown) {
                    const angle = Phaser.Math.Angle.Between(this.x, this.y, target.x, target.y);
                    this.setVelocity(Math.cos(angle) * (this.speed * 0.5), Math.sin(angle) * (this.speed * 0.5));
                }
            } else {
                // 検出範囲内・攻撃範囲外：プレイヤーに向かって移動（接近時は加速）
                const angle = Phaser.Math.Angle.Between(this.x, this.y, target.x, target.y);
                const moveSpeed = distance < 100 ? this.speed * 1.5 : this.speed;
                const vx = Math.cos(angle) * moveSpeed;
                const vy = Math.sin(angle) * moveSpeed;
                this.setVelocity(vx, vy);
            }
        } else {
            // 検出範囲外：ランダム移動
            this.setVelocity(this.direction.x * this.speed, this.direction.y * this.speed);
        }
    }

    /**
     * プレイヤーへの攻撃を試みる
     */
    attemptAttack(time, target) {
        if (time - this.lastAttackTime < this.attackCooldown) return;
        this.lastAttackTime = time;

        if (!target || !target.active) return;

        // target.takeDamage() の中で、プレイヤーの反射ダメージ(spike_guard)などにより
        // この敵自身が倒されて destroy() されることがある。destroy() されると this.scene が
        // undefined になるので、先に scene を手元に控え、ダメージ後は生存を確認してから続きを行う。
        const scene = this.scene;
        if (!scene) return;

        if (target.takeDamage) {
            const buff = this.activeBuffs['attack_buff'];
            const bonus = buff ? (buff.value || 0) : 0;
            let damage = Math.ceil(this.atk + bonus);

            const targetLevel = (target.level !== undefined) ? target.level : (target.stats?.level ?? 1);
            damage = Math.ceil(damage * getLevelDiffMultiplier(this.level, targetLevel));

            target.takeDamage(damage, this);

            // 反撃で倒された場合は、これ以上何もしない
            if (!this.active || !this.scene) return;

            if (target.isSummon) this.showGuardText(target);
        }

        if (this.ai && this.ai.notifyDamageDealt) {
            this.ai.notifyDamageDealt(this.atk);
        }

        if (!target.isSummon && isCameraShakeEnabled(scene)) {
            scene.cameras?.main?.shake(50, 0.002);
        }

        console.log(`[Enemy] ${this.type} attacked ${target.isSummon ? 'summon' : 'player'} for ${this.atk} damage!`);
    }

    // 召喚獣が身代わりに攻撃を受けたときの「GUARD」表示
    showGuardText(target) {
        const scene = this.scene;
        if (!scene) return;
        const shieldText = scene.add.text(target.x, target.y - 40, '🛡️ GUARD', {
            fontSize: '11px',
            color: '#60a5fa',
            fontFamily: UI_FONT,
            stroke: '#000',
            strokeThickness: 2,
        }).setOrigin(0.5);
        scene.tweens.add({
            targets: shieldText,
            y: target.y - 70,
            alpha: 0,
            duration: 600,
            onComplete: () => shieldText.destroy(),
        });
    }

    setPosition(x, y) {
        // サーバーからの位置更新（補間用にターゲット位置を設定）
        if (this.isServerManaged) {
            this.targetX = x;
            this.targetY = y;
        } else {
            super.setPosition(x, y);
        }
    }

    updateRemotePosition() {
        // サーバー管理の敵の位置を補間して更新
        if (this.isServerManaged && this.targetX !== undefined && this.targetY !== undefined) {
            const dx = this.targetX - this.x;
            const dy = this.targetY - this.y;

            // 距離が大きい場合は即座に移動（ラグ補正）
            if (Math.abs(dx) > 30 || Math.abs(dy) > 30) {
                super.setPosition(this.targetX, this.targetY);
            } else {
                // スムーズに補間
                this.x += dx * this.lerpSpeed;
                this.y += dy * this.lerpSpeed;
            }
        }
    }

    die(socket = null) {
        if (!this.active) return; // 二重処理防止

        // 敵AIの学習を確定させる（死ぬときに学習）
        if (this.ai && this.ai.onDeath) {
            this.ai.onDeath();
            console.log(`[Enemy] ${this.type} died - AI learning finalized`);
        }

        // ボス（BattleSceneが一回限りで生成するローカル敵）やリスポーンなし指定の敵（無限の深淵など）は
        // リスポーンさせず、完全に破壊してdestroyイベントを発火させる
        const isOneOffLocal = !this.isServerManaged && (this.type === 'boss' || this.noRespawn);

        // サーバー管理されている敵、またはローカル破壊対象の敵は既存の破壊フローに任せる
        if (this.isServerManaged || isOneOffLocal) {
            if (this.moveEvent) this.moveEvent.remove();
            if (this.active && this.scene) {
                try {
                    if (this.hpBar) this.hpBar.destroy();
                    if (this.hpBarBg) this.hpBarBg.destroy();
                    if (this.nameText) this.nameText.destroy();
                    this.destroy();
                } catch (e) {
                    console.warn('Enemy: Failed to destroy', e);
                }
            }
            return;
        }

        // ローカル管理の敵は一旦無効化して、一定時間後に元のスポーン地点へリスポーンさせる
        // ビジュアル的には消えるが、オブジェクトは残して再利用する
        try {
            // 表示と当たり判定を無効化
            this.setActive(false);
            this.setVisible(false);
            if (this.body) this.body.enable = false;

            if (this.hpBar) this.hpBar.setVisible(false);
            if (this.hpBarBg) this.hpBarBg.setVisible(false);
            if (this.nameText) this.nameText.setVisible(false);

            // moveEvent は削除しておく（再生成は respawn() が行う）
            if (this.moveEvent) { this.moveEvent.remove(); this.moveEvent = null; }

            // リスポーンタイマー
            const delay = this.respawnDelay || 3000;
            this.scene.time.delayedCall(delay, () => this.respawn(), [], this);
        } catch (e) {
            console.warn('Enemy: Failed to process death for respawn', e);
            // 失敗したら従来通り破壊
            if (this.hpBar) this.hpBar.destroy();
            if (this.hpBarBg) this.hpBarBg.destroy();
            if (this.nameText) this.nameText.destroy();
            this.destroy();
        }
    }

    /**
     * ローカル敵のリスポーン処理
     */
    respawn() {
        try {
            // HPを回復して位置を元に戻す
            this.hp = this.maxHp;
            // setPosition はオーバーライドされているため、直接superで位置設定
            super.setPosition(this.spawnX, this.spawnY);

            // 再度アクティブにして当たり判定を有効化
            this.setActive(true);
            this.setVisible(true);
            if (this.body) {
                this.body.enable = true;
                this.body.reset(this.spawnX, this.spawnY);
            }

            if (this.hpBar) this.hpBar.setVisible(true);
            if (this.hpBarBg) this.hpBarBg.setVisible(true);
            if (this.nameText) this.nameText.setVisible(true);

            // ランダム移動イベントを再生成（非サーバー管理時）
            if (!this.isServerManaged) {
                this.moveEvent = this.scene.time.addEvent({
                    delay: 2000,
                    callback: () => this.changeDirection(),
                    loop: true
                });
            }

            // AI が有効なら学習を続けるための初期化（必要に応じて）
            if (this.ai && this.ai.setTrainingMode) {
                // 特に何もしないが、将来的にリセット処理を入れる余地を残す
            }

            console.log(`[Enemy] ${this.type} respawned at (${this.spawnX}, ${this.spawnY})`);
        } catch (e) {
            console.warn('Enemy: Failed to respawn properly', e);
        }
    }

    /**
     * 簡易スキル実行インターフェース（EnemyAI から呼ばれる）
     * skillName: 'attack' | 'heal' | 'buff'
     */
    useSkill(skillName, state = null) {
        const now = this.scene.time.now || Date.now();
        const cd = this.skillCooldowns[skillName] || 0;
        if (now < cd) return; // クール中

        switch (skillName) {
            case 'attack': {
                // 強攻撃: 範囲内なら大ダメージ
                const player = this.scene.player;
                if (player && player.active) {
                    const dist = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
                    if (dist <= (this.attackRange || 80) + 20) {
                        let dmg = Math.ceil(this.atk * 1.5);
                        dmg = Math.ceil(dmg * getLevelDiffMultiplier(this.level, player.stats?.level ?? 1));
                        if (player.takeDamage) player.takeDamage(dmg, this);
                        if (this.ai && this.ai.notifyDamageDealt) this.ai.notifyDamageDealt(dmg);
                        if (isCameraShakeEnabled(this.scene) && this.scene.cameras && this.scene.cameras.main) this.scene.cameras.main.shake(60, 0.003);
                    }
                }
                this.skillCooldowns[skillName] = now + 2000; // 2秒CD
                break;
            }
            case 'heal': {
                // 回復: 自身を回復
                const healAmount = Math.ceil((this.maxHp || 100) * 0.2);
                this.hp = Math.min(this.maxHp, this.hp + healAmount);
                if (this.ai && this.ai.notifyHeal) this.ai.notifyHeal(healAmount);
                this.skillCooldowns[skillName] = now + 5000; // 5秒CD
                // 簡易なエフェクト
                const txt = this.scene.add.text(this.x, this.y - 20, `+${healAmount}`, { fontSize: '12px', color: '#00ff00' });
                this.scene.tweens.add({ targets: txt, y: this.y - 60, alpha: 0, duration: 800, onComplete: () => txt.destroy() });
                break;
            }
            case 'buff': {
                // 攻撃力バフを自分に付与（数秒）
                const buffValue = Math.ceil(this.atk * 0.5);
                const duration = 6000; // ms
                this.activeBuffs['attack_buff'] = { value: buffValue, endTime: now + duration };
                // バフ終了は update 側で処理する簡易実装（ここではタイマーで解除）
                this.scene.time.delayedCall(duration, () => { delete this.activeBuffs['attack_buff']; }, [], this);
                this.skillCooldowns[skillName] = now + 8000; // 8秒CD
                // 簡易なビジュアル
                const fx = this.scene.add.circle(this.x, this.y - 10, 10, 0x00ffff, 0.6);
                this.scene.tweens.add({ targets: fx, alpha: 0, duration: 800, onComplete: () => fx.destroy() });
                break;
            }
            default:
                break;
        }
    }
}

export function getRandomSpawnPosition(scene, map) {
    const width = map.widthInPixels;
    const height = map.heightInPixels;
    const x = Phaser.Math.Between(50, width - 50);
    const y = Phaser.Math.Between(50, height - 50);
    return { x, y };
}
