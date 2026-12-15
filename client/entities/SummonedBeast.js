import { UI_FONT } from '../fontConfig.js';
import Enemy from "./Enemy.js";
import { getLevelDiffMultiplier } from "../utils/levelScaling.js";
import { areEffectsEnabled } from "../utils/effectsSettings.js";
import { COMBAT_CONFIG } from "../gameConstants.js";

let summonHitSequence = 0;
function summonCombatMeta() {
    summonHitSequence = (summonHitSequence + 1) % 1_000_000;
    return { skillId: 'summon_attack', actionId: `${Date.now().toString(36)}-s${summonHitSequence.toString(36)}` };
}

export default class SummonedBeast extends Phaser.Physics.Arcade.Sprite {
    constructor(scene, x, y, owner, type = "normal", skillLevel = 1) {
        // type: 'normal', 'mega', 'demon_lord', 'undead_knight', 'beast_king', 'great_spirit'
        let texture = "slime";
        if (type === "mega" || type === "mega_summon") texture = "dragon_boss";
        if (type === "demon_lord" || type === "demon_lord_summon") texture = "demon_boss";
        if (type === "undead_knight" || type === "undead_knight_summon") texture = "ruins_skeleton";
        if (type === "beast_king" || type === "beast_king_summon") texture = "dire_wolf";
        if (type === "great_spirit" || type === "great_spirit_summon") texture = "fire_elemental";

        super(scene, x, y, texture);
        this.owner = owner;
        this.isSummon = true;
        this.summonType = type;
        this.isMega =
            type === "mega" ||
            type === "mega_summon" ||
            type === "demon_lord" ||
            type === "demon_lord_summon" ||
            type === "undead_knight" ||
            type === "undead_knight_summon" ||
            type === "beast_king" ||
            type === "beast_king_summon" ||
            type === "great_spirit" ||
            type === "great_spirit_summon";

        scene.add.existing(this);
        scene.physics.add.existing(this);

        if (type === "normal") {
            this.setTint(0x9370db);
        } else if (type === "mega" || type === "mega_summon") {
            this.setTint(0xff00ff);
        } else if (type === "demon_lord" || type === "demon_lord_summon") {
            this.setTint(0xff5555); // 禍々しい赤
        } else if (type === "undead_knight" || type === "undead_knight_summon") {
            this.setTint(0xa855f7); // 紫紺のアンデッド
        } else if (type === "beast_king" || type === "beast_king_summon") {
            this.setTint(0xf59e0b); // 琥珀色の獣王
        } else if (type === "great_spirit" || type === "great_spirit_summon") {
            this.setTint(0x06b6d4); // 水晶色の精霊
        }

        // 表示サイズ: 敵より少し大きい程度に統一する
        const SUMMON_TARGET_WIDTH = {
            normal: 55,
            mega: 100,
            demon_lord: 130,
            undead_knight: 95,
            beast_king: 110,
            great_spirit: 90,
        };
        const sizeKey =
            (type === "mega" || type === "mega_summon") ? "mega" :
            (type === "demon_lord" || type === "demon_lord_summon") ? "demon_lord" :
            (type === "undead_knight" || type === "undead_knight_summon") ? "undead_knight" :
            (type === "beast_king" || type === "beast_king_summon") ? "beast_king" :
            (type === "great_spirit" || type === "great_spirit_summon") ? "great_spirit" : "normal";

        const targetWidth = SUMMON_TARGET_WIDTH[sizeKey] || 70;
        const sourceImage = scene.textures.get(texture)?.getSourceImage();
        const baseWidth = sourceImage ? sourceImage.width : 32;
        this.setScale(targetWidth / baseWidth);

        // ステータス設定
        let baseHp = 50000;
        let atkMultiplier = 1.8;
        let speedBonus = 0;
        let atkBaseMult = 2;
        let hateMultiplier = 2.5; // ヘイト集約倍率（敵がプレイヤーより召喚獣を狙いやすくなる）

        if (type === "mega" || type === "mega_summon") {
            baseHp = 150000;
            atkMultiplier = 3.5;
            speedBonus = 50;
            atkBaseMult = 3;
            hateMultiplier = 3.0;
        } else if (type === "demon_lord" || type === "demon_lord_summon") {
            baseHp = 500000;
            atkMultiplier = 7.0;
            speedBonus = 100;
            atkBaseMult = 5;
            hateMultiplier = 4.0;
        } else if (type === "undead_knight" || type === "undead_knight_summon") {
            // ネクロマンサーの冥界騎士: 超硬い盾役（ヘイト最大）
            baseHp = 480000;
            atkMultiplier = 4.5;
            speedBonus = 40;
            atkBaseMult = 3;
            hateMultiplier = 5.0; // 最優先で敵のターゲットを集める
        } else if (type === "beast_king" || type === "beast_king_summon") {
            // ビーストロードの百獣王: 高速＆前衛アタッカー
            baseHp = 380000;
            atkMultiplier = 6.0;
            speedBonus = 80;
            atkBaseMult = 4;
            hateMultiplier = 3.5;
        } else if (type === "great_spirit" || type === "great_spirit_summon") {
            // スピリットマスターの大精霊: 精霊障壁＆高知力攻撃
            baseHp = 420000;
            atkMultiplier = 5.5;
            speedBonus = 50;
            atkBaseMult = 4.5;
            hateMultiplier = 3.5;
        }

        this.hateMultiplier = hateMultiplier;

        // スキルレベルによる倍率 (レベル1で1.0倍、レベル10で2.25倍程度)
        const levelMult = 1 + (skillLevel - 1) * COMBAT_CONFIG.SKILL_LEVEL_BONUS;

        this.maxHp = Math.ceil(baseHp * levelMult);
        this.hp = this.maxHp;
        // 召喚獣の攻撃力も、スキルと同じ「全体の火力つまみ」に合わせる（召喚職だけ強くなりすぎないように）
        this.atk = Math.ceil(
            (owner.stats.int * atkBaseMult + owner.stats.atk * atkMultiplier) *
                levelMult * COMBAT_CONFIG.SKILL_DAMAGE_SCALE,
        );
        this.speed = 120 + owner.stats.dex * 2 + speedBonus + skillLevel * 5;
        this.searchRange =
            (350 + owner.stats.int * 15) *
            (type !== "normal" ? 1.5 : 1) *
            (1 + (skillLevel - 1) * 0.05);

        // レベル差補正用: 召喚主(プレイヤー)のレベルを召喚獣のレベルとして扱う
        this._owner = owner;

        // 自然減衰: 以前はMPを継続的に消費し続け、MPが尽きると消滅する仕様だったが、
        // 召喚コスト（mpCost）を大幅に引き上げたうえで、維持コストは廃止した。
        // 代わりに、召喚獣自身のHPが一定間隔で一定量ずつ減っていき、
        // 0になったら（他のダメージで倒れたときと同様に）消滅する。
        this.decayInterval = 3000; // ms: この間隔で自然減衰ダメージが入る
        let decayRatio = 0.05; // 1回の減衰で失うHPの割合（maxHp基準、召喚時に固定）

        // 精霊の共鳴 (パッシブ): 自然減衰ダメージ-50%（＝召喚獣がより長持ちする）
        if (owner.stats.unlockedSkills?.includes("spirit_link")) {
            decayRatio *= 0.5;
        }

        this.decayDamage = Math.ceil(this.maxHp * decayRatio);
        this.lastDecayTime = 0;

        // クールダウン用
        this.lastAttackTime = 0;
        this.target = null;

        // HPバー
        this.hpBarBg = scene.add.rectangle(0, 0, 30, 4, 0x000000).setDepth(10);
        let barColor = 0x9370db;
        if (type === "mega" || type === "mega_summon") barColor = 0xff00ff;
        if (type === "demon_lord" || type === "demon_lord_summon") barColor = 0xff0000;
        if (type === "undead_knight" || type === "undead_knight_summon") barColor = 0xa855f7;
        if (type === "beast_king" || type === "beast_king_summon") barColor = 0xf59e0b;
        if (type === "great_spirit" || type === "great_spirit_summon") barColor = 0x06b6d4;
        this.hpBar = scene.add.rectangle(0, 0, 30, 4, barColor).setDepth(11);

        // パーティクルエフェクト
        let pScale = 0.1;
        let pTint = 0x9370db;
        if (type !== "normal") {
            pScale = 0.3;
            pTint =
                type === "demon_lord" || type === "demon_lord_summon"
                    ? 0xff0000
                    : type === "undead_knight" || type === "undead_knight_summon"
                    ? 0xa855f7
                    : type === "beast_king" || type === "beast_king_summon"
                    ? 0xf59e0b
                    : type === "great_spirit" || type === "great_spirit_summon"
                    ? 0x06b6d4
                    : 0xff00ff;
        }

        // 召喚獣が生きている間ずっと発生し続けるエミッターなので、
        // エフェクトOFF設定時は生成自体をスキップする（継続的なラグの原因だったため）。
        this.emitter = null;
        if (areEffectsEnabled(scene)) {
            this.emitter = scene.add.particles(0, 0, "water", {
                speed: { min: -20, max: 20 },
                scale: { start: pScale, end: 0 },
                alpha: { start: 0.5, end: 0 },
                lifespan: 500,
                blendMode: "ADD",
                tint: pTint,
                frequency: 100,
                follow: this,
            });
        }
    }

    // レベル差補正で参照する「召喚獣のレベル」＝召喚主のレベル
    get level() {
        return this._owner && this._owner.stats
            ? this._owner.stats.level || 1
            : 1;
    }

    updateSummon() {
        if (!this.active) return;

        // リモートプレイヤーの召喚獣はAIで動かない（位置同期のみ）
        if (this.owner && !this.owner.isLocal) {
            // HPバーのみ更新
            const hpPercent = Math.max(0, this.hp / this.maxHp);
            this.hpBar.width = 30 * hpPercent;
            this.hpBarBg.setPosition(this.x, this.y - 25);
            this.hpBar.setPosition(this.x, this.y - 25);
            return;
        }

        const now = this.scene.time.now;

        // HPバー更新
        const hpPercent = Math.max(0, this.hp / this.maxHp);
        this.hpBar.width = 30 * hpPercent;
        this.hpBarBg.setPosition(this.x, this.y - 25);
        this.hpBar.setPosition(this.x, this.y - 25);

        // 自然減衰 (一定間隔で一定量のダメージ)
        // 以前はここでMPを継続的に消費していたが、召喚コスト自体を引き上げたことで
        // 維持費は廃止。代わりに召喚獣自身のHPが一定間隔・一定量ずつ減っていき、
        // 通常のダメージと同じくHPが尽きたら消滅する（takeDamageを流用）。
        if (
            this.decayDamage > 0 &&
            (!this.lastDecayTime ||
                now - this.lastDecayTime > this.decayInterval)
        ) {
            this.lastDecayTime = now;
            this.takeDamage(this.decayDamage);
            if (!this.active) return; // 減衰で消滅した場合はここで終了
        }

        // ターゲットが有効かチェック
        if (
            this.target &&
            (!this.target.active ||
                Phaser.Math.Distance.Between(
                    this.x,
                    this.y,
                    this.target.x,
                    this.target.y,
                ) >
                    this.searchRange * 1.5)
        ) {
            this.target = null;
        }

        // ターゲットがいない場合は新しいターゲットを探す
        if (!this.target) {
            this.findNewTarget();
        }

        if (this.target) {
            // ターゲットに向かって移動
            this.scene.physics.moveToObject(this, this.target, this.speed);
            const dist = Phaser.Math.Distance.Between(
                this.x,
                this.y,
                this.target.x,
                this.target.y,
            );

            // 攻撃
            if (dist < 50) {
                if (now - this.lastAttackTime > 800) {
                    // 攻撃速度も少し向上
                    let damage = this.atk;
                    let isCrit = false;

                    // クリティカル判定 (プレイヤーのクリティカル率を参照)
                    const critChance =
                        this.owner && this.owner.stats
                            ? this.owner.stats.critChance || 0
                            : 0;
                    // 上位召喚ならさらにクリティカル率アップ
                    let netCritChance = critChance;
                    if (this.summonType !== "normal") netCritChance += 0.1;
                    if (
                        this.summonType === "demon_lord" ||
                        this.summonType === "demon_lord_summon"
                    )
                        netCritChance += 0.1;

                    if (Math.random() < netCritChance) {
                        damage = Math.ceil(damage * 1.5);
                        isCrit = true;
                    }

                    // レベル差補正（召喚主のレベル vs 敵のレベル）
                    damage = Math.ceil(
                        damage *
                            getLevelDiffMultiplier(
                                this.level,
                                this.target.level ?? 1,
                            ),
                    );

                    this.target.takeDamage(damage, this.owner, null, null, summonCombatMeta());

                    // クリティカル演出
                    if (isCrit) {
                        if (this.scene && this.scene.showHitEffect) {
                            this.scene.showHitEffect(
                                this.target.x,
                                this.target.y - 20,
                                0xffff00,
                            );
                        }
                        const critText = this.scene.add
                            .text(
                                this.target.x,
                                this.target.y - 40,
                                "CRITICAL!",
                                {
                                    fontSize: "12px",
                                    color: "#ffff00",
                                    fontFamily: UI_FONT,
                                    stroke: "#000",
                                    strokeThickness: 3,
                                },
                            )
                            .setOrigin(0.5);
                        this.scene.tweens.add({
                            targets: critText,
                            y: this.target.y - 80,
                            alpha: 0,
                            duration: 800,
                            onComplete: () => critText.destroy(),
                        });
                    }

                    this.lastAttackTime = now;

                    // ジャンピングアタック風エフェクト
                    this.scene.tweens.add({
                        targets: this,
                        y: this.y - 10,
                        duration: 100,
                        yoyo: true,
                    });
                }
                this.setVelocity(0, 0);
            }
        } else {
            // 敵がいない場合はプレイヤーを追尾
            const distToOwner = Phaser.Math.Distance.Between(
                this.x,
                this.y,
                this.owner.x,
                this.owner.y,
            );
            if (distToOwner > 60) {
                this.scene.physics.moveToObject(this, this.owner, this.speed);
            } else {
                this.setVelocity(0, 0);
            }
        }
    }

    findNewTarget() {
        if (!this.scene) return;
        const enemies = this.scene.children.list.filter(
            (child) => child instanceof Enemy && child.active,
        );
        let nearest = null;
        let minDist = this.searchRange;

        enemies.forEach((enemy) => {
            const dist = Phaser.Math.Distance.Between(
                this.x,
                this.y,
                enemy.x,
                enemy.y,
            );
            if (dist < minDist) {
                minDist = dist;
                nearest = enemy;
            }
        });

        this.target = nearest;
    }

    takeDamage(amount) {
        if (!this.active) return;
        this.hp -= amount;

        // ダメージ表示
        const damageText = this.scene.add
            .text(this.x, this.y - 30, `-${amount}`, {
                fontSize: "11px",
                color: "#9370db",
                fontFamily: UI_FONT,
                stroke: "#000",
                strokeThickness: 2,
            })
            .setOrigin(0.5);

        this.scene.tweens.add({
            targets: damageText,
            y: this.y - 60,
            alpha: 0,
            duration: 800,
            onComplete: () => damageText.destroy(),
        });

        if (this.hp <= 0) {
            this.scene.destroySummon(this);
        }
    }

    commandAttack() {
        if (!this.active) return;

        // ターゲット再検索
        if (!this.target) this.findNewTarget();

        // 以前はここで「攻撃クールダウンのリセット」と「3秒間だけ速度2倍」しか
        // 行っていなかった。召喚獣は元々0.8秒間隔で自動攻撃しており、
        // 既に射程(50px)内にいなければ何も見た目上の変化が起きないため、
        // 「本当に機能してるのか」と疑われるくらい効果が体感できなかった。
        // 「命令」らしく、距離に関わらずその場で強打を叩き込む即時ダメージを
        // 追加し、押した瞬間に必ず効果が見えるようにする。
        if (this.target && this.target.active) {
            let damage = Math.ceil(this.atk * 2.2);
            damage = Math.ceil(
                damage *
                    getLevelDiffMultiplier(this.level, this.target.level ?? 1),
            );

            this.target.takeDamage(damage, this.owner, null, null, summonCombatMeta());
            // 通常攻撃のクールダウン判定は scene.time.now（Phaserのシーン内時間）を
            // 基準にしている。ここで Date.now()（実時間のUnixミリ秒）を代入すると、
            // 桁違いに大きい値になり「now - lastAttackTime」が恒久的に大きな負の数
            // になって、以後ずっと攻撃のクールダウンが解除されない
            // （＝召喚獣が二度と攻撃しなくなる）バグになる。必ず scene.time.now を使う。
            this.lastAttackTime = this.scene.time.now;

            if (this.scene.showHitEffect)
                this.scene.showHitEffect(
                    this.target.x,
                    this.target.y,
                    0xff3333,
                );

            const text = this.scene.add
                .text(
                    this.target.x,
                    this.target.y - 50,
                    `命令実行！ -${damage}`,
                    {
                        fontSize: "12px",
                        color: "#ff3333",
                        fontFamily: UI_FONT,
                        stroke: "#000",
                        strokeThickness: 3,
                    },
                )
                .setOrigin(0.5);
            this.scene.tweens.add({
                targets: text,
                y: this.target.y - 90,
                alpha: 0,
                duration: 1000,
                onComplete: () => text.destroy(),
            });
        }

        // 追撃のための一時スピードアップ（近くにターゲットがいなくても、駆け寄りは速くなる）
        if (this.target) {
            const originalSpeed = this.speed;
            this.speed *= 2;

            this.scene.time.delayedCall(3000, () => {
                if (this.active) this.speed = originalSpeed;
            });

            // エフェクト
            const shoutText = this.scene.add
                .text(this.x, this.y - 40, "突撃！", {
                    fontSize: "12px",
                    color: "#ff0000",
                    fontFamily: UI_FONT,
                    stroke: "#000",
                    strokeThickness: 3,
                })
                .setOrigin(0.5);
            this.scene.tweens.add({
                targets: shoutText,
                y: this.y - 80,
                alpha: 0,
                duration: 1000,
                onComplete: () => shoutText.destroy(),
            });
        }
    }

    preDestroy() {
        if (this.hpBar) this.hpBar.destroy();
        if (this.hpBarBg) this.hpBarBg.destroy();

        // 召喚獣消滅時の一瞬のラグ対策:
        // 以前はここで発生中のパーティクルエミッターを即座にdestroy()していた。
        // followしているエミッターの即時destroyは、生存中のパーティクル群を
        // まとめて片付ける処理が消滅と同じフレームに乗ってしまい、体感できる
        // 一瞬のヒッチの原因になっていた（buffVisuals.jsのバフエフェクトは
        // 既にstop→遅延destroyの形にしてあり、こちらだけ即時destroyのままだった）。
        // stop()で新規発生だけ止め、実際の破棄は既存パーティクルが消え切る
        // 頃合い（寿命500ms分を見て600ms後）まで遅らせて、負荷を分散させる。
        if (this.emitter) {
            const emitter = this.emitter;
            emitter.stop();
            this.scene.time.delayedCall(600, () => emitter.destroy());
            this.emitter = null;
        }
    }
}
