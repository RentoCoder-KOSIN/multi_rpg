import { UI_FONT } from '../fontConfig.js';
import { SKILLS } from '../data/skills.js';
import { areEffectsEnabled, isLowSpecMode } from '../utils/effectsSettings.js';

// 他プレイヤーが使ったスキルはパーティクル数を減らして負荷を下げる
const REMOTE_EFFECT_SCALE = 0.5;

// Actor depth is sorted by world Y. Keep transient combat effects just in front
// of the actor at their location; fixed depths (18–22) put them behind almost
// every character once they move down the map.
function effectDepth(y, offset = 24) {
    return Math.max(1, (Number.isFinite(y) ? y : 0) + offset);
}

/** Pixel-art ground sigil used as a brief cast cue for magical skills. */
function showCastSigil(scene, x, y, color, skillId, lowSpec, isRemote) {
    const radius = lowSpec ? 19 : (['meteor_swarm', 'abyss_storm', 'divine_judgment', 'judgment_light'].includes(skillId) ? 34 : 25);
    const depth = effectDepth(y, -3);
    const outer = scene.add.graphics().setPosition(x, y).setDepth(depth);
    const inner = scene.add.graphics().setPosition(x, y).setDepth(depth + 0.1);
    const alpha = isRemote ? 0.48 : 0.78;
    // Several dark skills define near-black tint values that disappear against
    // grass or stone. Keep their identity through the shape and lift the rune
    // stroke to a readable violet.
    const glyphColor = color < 0x404040 ? 0xc084fc : color;
    const sides = ['thunder', 'chain_lightning', 'thunder_judgment'].some(id => skillId.includes(id)) ? 8
        : ['fire', 'flame', 'meteor', 'dragon'].some(part => skillId.includes(part)) ? 6
            : ['dark', 'abyss', 'curse', 'void', 'death', 'shadow'].some(part => skillId.includes(part)) ? 5 : 4;

    // Chunky rings and radial runes stay legible at the game's zoom level.
    outer.lineStyle(2, glyphColor, alpha);
    outer.strokeCircle(0, 0, radius);
    outer.lineStyle(1, 0xffffff, alpha * 0.72);
    outer.strokeCircle(0, 0, radius * 0.72);
    for (let i = 0; i < sides; i++) {
        const angle = (Math.PI * 2 * i / sides) - Math.PI / 2;
        const ix = Math.cos(angle) * radius * 0.72;
        const iy = Math.sin(angle) * radius * 0.72;
        const ox = Math.cos(angle) * radius;
        const oy = Math.sin(angle) * radius;
        outer.lineBetween(ix, iy, ox, oy);
        const runeX = Math.cos(angle + Math.PI / sides) * radius * 0.86;
        const runeY = Math.sin(angle + Math.PI / sides) * radius * 0.86;
        outer.fillStyle(glyphColor, alpha);
        outer.fillRect(runeX - 2, runeY - 2, 4, 4);
    }

    // Spell families receive different inner geometry, not just a tint.
    inner.lineStyle(1.5, glyphColor, alpha);
    if (sides === 6) {
        for (let i = 0; i < 3; i++) {
            const a = -Math.PI / 2 + i * Math.PI * 2 / 3;
            const b = a + Math.PI * 2 / 3;
            inner.lineBetween(Math.cos(a) * radius * 0.57, Math.sin(a) * radius * 0.57,
                Math.cos(b) * radius * 0.57, Math.sin(b) * radius * 0.57);
        }
    } else if (sides === 8) {
        inner.strokeCircle(0, 0, radius * 0.42);
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2;
            inner.lineBetween(Math.cos(a) * radius * 0.22, Math.sin(a) * radius * 0.22,
                Math.cos(a) * radius * 0.62, Math.sin(a) * radius * 0.62);
        }
    } else if (sides === 5) {
        for (let i = 0; i < 5; i++) {
            const a = -Math.PI / 2 + i * Math.PI * 2 / 5;
            const b = a + Math.PI * 4 / 5;
            inner.lineBetween(Math.cos(a) * radius * 0.55, Math.sin(a) * radius * 0.55,
                Math.cos(b) * radius * 0.55, Math.sin(b) * radius * 0.55);
        }
    } else {
        inner.strokeCircle(0, 0, radius * 0.38);
        inner.lineBetween(-radius * 0.35, 0, radius * 0.35, 0);
        inner.lineBetween(0, -radius * 0.35, 0, radius * 0.35);
    }

    scene.tweens.add({
        targets: outer, angle: 360, alpha: 0, scale: 1.16,
        duration: lowSpec ? 420 : 650,
        onComplete: () => outer.destroy()
    });
    scene.tweens.add({
        targets: inner, angle: -360, alpha: 0, scale: 0.65,
        duration: lowSpec ? 360 : 520,
        onComplete: () => inner.destroy()
    });
}

/**
 * プロシージャル Canvas テクスチャの初期化（初回呼び出し時に自動生成）
 * 外部画像アセットに依存せず、常に鮮明で多彩なパーティクルと図形を提供する
 */
export function ensureVfxTextures(scene) {
    if (!scene || !scene.textures || scene.textures.exists('vfx_flare')) return;

    try {
        // 1. vfx_flare: 中心が純白で滑らかにフェードアウトする発光オーブ
        const flare = document.createElement('canvas');
        flare.width = 32; flare.height = 32;
        const fctx = flare.getContext('2d');
        const fgrad = fctx.createRadialGradient(16, 16, 0, 16, 16, 16);
        fgrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        fgrad.addColorStop(0.25, 'rgba(255, 255, 255, 0.85)');
        fgrad.addColorStop(0.6, 'rgba(255, 255, 255, 0.25)');
        fgrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        fctx.fillStyle = fgrad;
        fctx.fillRect(0, 0, 32, 32);
        scene.textures.addCanvas('vfx_flare', flare);

        // 2. vfx_spark: 鋭く尖った四芒星（十字のスパーク火花・会心・電撃）
        const spark = document.createElement('canvas');
        spark.width = 32; spark.height = 32;
        const sctx = spark.getContext('2d');
        sctx.fillStyle = '#ffffff';
        sctx.beginPath();
        sctx.moveTo(16, 0);
        sctx.quadraticCurveTo(16, 16, 32, 16);
        sctx.quadraticCurveTo(16, 16, 16, 32);
        sctx.quadraticCurveTo(16, 16, 0, 16);
        sctx.quadraticCurveTo(16, 16, 16, 0);
        sctx.closePath();
        sctx.fill();
        scene.textures.addCanvas('vfx_spark', spark);

        // 3. vfx_crescent: 鋭い三日月形の弧（斬撃ブレード）
        const cres = document.createElement('canvas');
        cres.width = 64; cres.height = 64;
        const cctx = cres.getContext('2d');
        cctx.fillStyle = '#ffffff';
        cctx.beginPath();
        cctx.arc(32, 32, 28, -Math.PI * 0.45, Math.PI * 0.45, false);
        cctx.arc(22, 32, 24, Math.PI * 0.45, -Math.PI * 0.45, true);
        cctx.closePath();
        cctx.fill();
        scene.textures.addCanvas('vfx_crescent', cres);

        // 4. vfx_ring: 滑らかに光る衝撃波リング
        const ring = document.createElement('canvas');
        ring.width = 64; ring.height = 64;
        const rctx = ring.getContext('2d');
        rctx.strokeStyle = '#ffffff';
        rctx.lineWidth = 4;
        rctx.beginPath();
        rctx.arc(32, 32, 26, 0, Math.PI * 2);
        rctx.stroke();
        scene.textures.addCanvas('vfx_ring', ring);

        // 5. vfx_crystal: 鋭利な氷結晶（ダイアモンド）
        const crys = document.createElement('canvas');
        crys.width = 32; crys.height = 32;
        const crctx = crys.getContext('2d');
        crctx.fillStyle = '#ffffff';
        crctx.beginPath();
        crctx.moveTo(16, 2);
        crctx.lineTo(26, 16);
        crctx.lineTo(16, 30);
        crctx.lineTo(6, 16);
        crctx.closePath();
        crctx.fill();
        scene.textures.addCanvas('vfx_crystal', crys);

        // 6. vfx_smoke: ソフトな半透明煙
        const smk = document.createElement('canvas');
        smk.width = 48; smk.height = 48;
        const smctx = smk.getContext('2d');
        const smgrad = smctx.createRadialGradient(24, 24, 0, 24, 24, 24);
        smgrad.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
        smgrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.35)');
        smgrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        smctx.fillStyle = smgrad;
        smctx.fillRect(0, 0, 48, 48);
        scene.textures.addCanvas('vfx_smoke', smk);

        // 7. vfx_magic_circle: 二重円と六芒星の幾何学魔法陣
        const mc = document.createElement('canvas');
        mc.width = 128; mc.height = 128;
        const mctx = mc.getContext('2d');
        mctx.strokeStyle = '#ffffff';
        mctx.lineWidth = 2;
        mctx.beginPath();
        mctx.arc(64, 64, 60, 0, Math.PI * 2);
        mctx.arc(64, 64, 52, 0, Math.PI * 2);
        mctx.stroke();
        const r = 48;
        mctx.beginPath();
        for (let i = 0; i < 3; i++) {
            const a = (i * 2 * Math.PI / 3) - Math.PI / 2;
            const x = 64 + r * Math.cos(a);
            const y = 64 + r * Math.sin(a);
            if (i === 0) mctx.moveTo(x, y); else mctx.lineTo(x, y);
        }
        mctx.closePath();
        mctx.stroke();
        mctx.beginPath();
        for (let i = 0; i < 3; i++) {
            const a = (i * 2 * Math.PI / 3) + Math.PI / 2;
            const x = 64 + r * Math.cos(a);
            const y = 64 + r * Math.sin(a);
            if (i === 0) mctx.moveTo(x, y); else mctx.lineTo(x, y);
        }
        mctx.closePath();
        mctx.stroke();
        scene.textures.addCanvas('vfx_magic_circle', mc);
    } catch (e) {
        // Fallback silently if canvas is not supported in test environment
    }
}

/**
 * 敵へのヒット演出（火花スプラッシュ＋微小フラッシュ）
 */
export function showHitEffect(scene, x, y, color = 0xffffff) {
    if (!areEffectsEnabled(scene)) return;
    ensureVfxTextures(scene);
    pixelBurst(scene, x, y, color, 5, 24, 210, 3);
    const flash = scene.add.rectangle(x, y, 8, 8, 0xffffff).setDepth(effectDepth(y));
    scene.tweens.add({ targets: flash, scale: 0.25, alpha: 0, duration: 90, onComplete: () => flash.destroy() });
}

/**
 * クリティカルヒット演出（特大火花＋黄金リング＋弾む文字）
 */
export function showCriticalEffect(scene, enemy) {
    if (!areEffectsEnabled(scene)) return;
    ensureVfxTextures(scene);

    const x = enemy.x;
    const y = enemy.y - 20;

    // 黄金の衝撃リング
    if (scene.textures.exists('vfx_ring')) {
        const ring = scene.add.image(x, y, 'vfx_ring').setDepth(effectDepth(y, -2)).setTint(0xffd700).setAlpha(0.9).setScale(0.3);
        ring.setBlendMode('ADD');
        scene.tweens.add({
            targets: ring,
            scale: 1.4,
            alpha: 0,
            duration: 250,
            onComplete: () => ring.destroy()
        });
    }

    // 激しい火花バースト
    const hitTex = scene.textures.exists('vfx_spark') ? 'vfx_spark' : 'water';
    const critEmitter = scene.add.particles(x, y, hitTex, {
        speed: { min: 100, max: 280 },
        scale: { start: 0.8, end: 0 },
        alpha: { start: 1, end: 0 },
        lifespan: 350,
        blendMode: 'ADD',
        tint: 0xffd700,
        quantity: 8
    }).setDepth(effectDepth(y));
    scene.time.delayedCall(350, () => critEmitter.destroy());

    // 弾む「CRITICAL!」
    const critText = scene.add.text(x, y - 25, 'CRITICAL!', {
        fontSize: '18px',
        color: '#ffea00',
        fontFamily: UI_FONT,
        stroke: '#000000',
        strokeThickness: 5
    }).setOrigin(0.5).setDepth(effectDepth(y, 36)).setScale(1.5);

    scene.tweens.add({
        targets: critText,
        scale: 1.0,
        duration: 120,
        ease: 'Back.easeOut',
        onComplete: () => {
            scene.tweens.add({
                targets: critText,
                y: y - 75,
                alpha: 0,
                duration: 650,
                onComplete: () => critText.destroy()
            });
        }
    });
}

/**
 * スキル発動時のメイン演出
 */
export function applySkillEffect(scene, skillId, sourceUser, isRemote = false) {
    if (!areEffectsEnabled(scene)) return;
    ensureVfxTextures(scene);

    // 通常攻撃の簡易スラッシュエフェクト
    if (skillId === 'basic_attack') {
        const direction = sourceUser.facingDirection || 1;
        const cresTex = scene.textures.exists('vfx_crescent') ? 'vfx_crescent' : null;
        if (cresTex) {
            const slash = scene.add.image(sourceUser.x + direction * 28, sourceUser.y, 'vfx_crescent').setDepth(effectDepth(sourceUser.y));
            slash.setTint(0xffffff).setAlpha(0.9).setScale(direction * 0.9, 0.9).setAngle(direction * -20);
            slash.setBlendMode('ADD');
            scene.tweens.add({
                targets: slash,
                scaleX: direction * 1.4,
                scaleY: 1.4,
                alpha: 0,
                duration: 150,
                onComplete: () => slash.destroy()
            });
        } else {
            const slash = scene.add.rectangle(sourceUser.x + direction * 22, sourceUser.y, 36, 6, 0xffffff, 0.7).setDepth(effectDepth(sourceUser.y));
            scene.tweens.add({ targets: slash, scaleY: 3, alpha: 0, angle: direction * 45, duration: 140, onComplete: () => slash.destroy() });
        }
        return;
    }

    const skill = SKILLS[skillId];
    if (!skill) return;

    const lowSpec = isLowSpecMode(scene);
    const actualRange = skill.range || 80;
    const effectScale = actualRange / 80;

    // スキル名ポップアップ（属性に応じた文字色）
    const fontSize = isRemote ? '10px' : '13px';
    const textYOffset = isRemote ? -50 : -60;
    const skillColor = skill.color || 0xffffff;
    const hexColor = '#' + skillColor.toString(16).padStart(6, '0');

    const text = scene.add.text(sourceUser.x, sourceUser.y + textYOffset, skill.name, {
        fontSize: fontSize,
        color: hexColor,
        fontFamily: UI_FONT,
        stroke: '#000000',
        strokeThickness: 3
    }).setOrigin(0.5).setDepth(effectDepth(sourceUser.y, 52));
    scene.tweens.add({ targets: text, y: sourceUser.y - 100, alpha: 0, duration: 900, onComplete: () => text.destroy() });

    const startX = sourceUser.x;
    const startY = sourceUser.y;
    const remoteScale = isRemote ? REMOTE_EFFECT_SCALE : 1;
    const lowSpecScale = lowSpec ? 0.35 : 1.0;
    const direction = sourceUser.facingDirection || 1;
    // 向いている方向（単位ベクトル。縦・斜めを含む）。無ければ左右(direction)から作る
    const fv = sourceUser.facingVec;
    const fl = fv ? Math.hypot(fv.x, fv.y) : 0;
    const vec = fl > 0 ? { x: fv.x / fl, y: fv.y / fl } : { x: direction, y: 0 };
    // 縦向きが優位なときだけ、斬撃・光線を回転させる（横向きは従来の見た目のまま）
    const vertical = Math.abs(vec.y) > Math.abs(vec.x);
    const rot = Math.atan2(vec.y, vec.x);

    const ctx = {
        scene, skill, skillId, isRemote, actualRange, effectScale, startX, startY, remoteScale,
        direction, vec, vertical, rot, lowSpec, lowSpecScale, skillColor
    };

    // Short ground glyphs make spell casts read as deliberate magic, while
    // remaining below characters and avoiding long-lived screen clutter.
    const magicalCast = !!skill.element || skill.vfx === 'blast' || skill.vfx === 'support'
        || skill.targetType === 'party' || !!skill.effect?.healPower || !!skill.effect?.buffType
        || ['blink', 'mana_shield', 'mana_well', 'spirit_bolt', 'arcane_barrage', 'summon',
            'mega_summon', 'demon_lord_summon', 'undead_knight_summon', 'beast_king_summon',
            'great_spirit_summon', 'sanctuary', 'holy_sanctuary', 'purifying_ward'].includes(skillId);
    if (magicalCast && skill.type === 'active') {
        showCastSigil(scene, startX, startY + 12, skillColor, skillId, lowSpec, isRemote);
    }

    // 技の形と動きで見分けられる専用シグネチャ。共通分類より先に再生する。
    // パッシブは発動演出を持たず、効果発生時の戦闘側フィードバックに任せる。
    if (skill.type === 'active' && playPixelSignature(ctx)) return;

    // 汎用パーティクル生成ヘルパー
    ctx.createBurst = (color, count = 10, speed = 100, tex = 'vfx_flare') => {
        const lifespan = lowSpec ? 250 : 450;
        const configuredCount = skill.vfxOptions?.particleCount;
        const baseCount = Number.isFinite(configuredCount) && configuredCount > 0 ? configuredCount * count / 15 : count;
        const qty = Math.max(1, Math.ceil(baseCount * effectScale * remoteScale * lowSpecScale));
        const usedTex = scene.textures.exists(tex) ? tex : 'water';
        const emitter = scene.add.particles(startX, startY, usedTex, {
            speed: { min: -speed * effectScale, max: speed * effectScale },
            scale: { start: 0.6 * effectScale, end: 0 },
            alpha: { start: 1, end: 0 },
            lifespan,
            blendMode: 'ADD',
            tint: color,
            quantity: qty
        }).setDepth(effectDepth(startY));
        scene.time.delayedCall(lifespan, () => emitter.destroy());
    };

    // 演出タイプ（明示指定がなければスキルの性質から自動推定）
    let vfxType = skill.vfx;
    if (!vfxType) {
        if (skill.targetType === 'party' || skill.effect?.buffType || skill.effect?.healPower) {
            vfxType = 'support';
        } else if (skill.element || (skill.rangeType === 'circle' && skill.range > 120)) {
            vfxType = 'blast';
        } else if (skill.rangeType === 'fan' || (skill.rangeType === 'line' && skill.range > 200)) {
            vfxType = 'projectile';
        } else {
            vfxType = 'slash';
        }
    }
    const play = VFX_PLAYERS[vfxType];
    if (play) {
        play(ctx);
    } else {
        ctx.createBurst(skillColor, 15, 120);
    }
}

// 低解像度の四角い粒子を直接描画し、既存の滑らかな光球だけに頼らない。
function pixelBurst(scene, x, y, color, count = 8, spread = 44, duration = 360, size = 4) {
    const objects = [];
    for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i / count) + Phaser.Math.FloatBetween(-0.2, 0.2);
        const distance = Phaser.Math.Between(Math.round(spread * 0.35), spread);
        const px = scene.add.rectangle(x, y, size, size, color).setDepth(effectDepth(y));
        objects.push(px);
        scene.tweens.add({
            targets: px,
            x: x + Math.cos(angle) * distance,
            y: y + Math.sin(angle) * distance,
            alpha: 0,
            scale: 0.25,
            duration: duration + Phaser.Math.Between(-60, 60),
            onComplete: () => px.destroy()
        });
    }
    return objects;
}

function pixelRing(scene, x, y, radius, color, count = 12, duration = 380, size = 4) {
    for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count;
        const dot = scene.add.rectangle(x, y, size, size, color).setDepth(effectDepth(y));
        scene.tweens.add({
            targets: dot,
            x: x + Math.cos(angle) * radius,
            y: y + Math.sin(angle) * radius,
            alpha: 0,
            duration,
            onComplete: () => dot.destroy()
        });
    }
}

function pixelTrail(scene, x, y, vec, color, length = 5, gap = 9) {
    for (let i = 1; i <= length; i++) {
        const ghostY = y - vec.y * i * gap;
        const ghost = scene.add.rectangle(x - vec.x * i * gap, ghostY, 7, 7, color, 0.7 - i * 0.1).setDepth(effectDepth(ghostY));
        scene.time.delayedCall(i * 35, () => {
            if (!ghost.active) return;
            scene.tweens.add({ targets: ghost, alpha: 0, scale: 0.4, duration: 160, onComplete: () => ghost.destroy() });
        });
    }
}

function playPixelSignature(ctx) {
    const { scene, skillId, skill, startX, startY, vec, actualRange, effectScale, skillColor, lowSpec, isRemote } = ctx;
    const tx = startX + vec.x * Math.min(actualRange, 210);
    const ty = startY + vec.y * Math.min(actualRange, 210);
    const density = (lowSpec ? 0.55 : 1) * (isRemote ? REMOTE_EFFECT_SCALE : 1);
    const configuredCount = skill.vfxOptions?.particleCount;
    const countScale = Number.isFinite(configuredCount) && configuredCount > 0 ? configuredCount / 15 : 1;
    const count = n => Math.max(3, Math.round(n * density * countScale));
    const shake = (duration = 100, intensity = 0.002) => {
        if (!isRemote && !lowSpec && skill.vfxOptions?.shake !== false) {
            scene.cameras.main.shake(duration, skill.vfxOptions?.shake === true ? intensity * 1.25 : intensity);
        }
    };

    // 煙幕：四角い煙の塊が足元から広がり、視界を塞ぎ続けない短い演出。
    if (skillId === 'smoke_bomb') {
        for (let i = 0; i < count(9); i++) {
            const smoke = scene.add.rectangle(startX + Phaser.Math.Between(-12, 12), startY + Phaser.Math.Between(-8, 8), 9, 7, i % 2 ? 0x64748b : 0x94a3b8, 0.8).setDepth(effectDepth(startY));
            scene.tweens.add({ targets: smoke, x: smoke.x + Phaser.Math.Between(-38, 38), y: smoke.y - Phaser.Math.Between(10, 30), scale: 2.2, alpha: 0, duration: 480, onComplete: () => smoke.destroy() });
        }
        pixelRing(scene, startX, startY, 46, 0x94a3b8, count(10), 300, 3);
        return true;
    }

    // 召喚：地面の段階的なルーン輪と、召喚体が出現する位置への集束粒子。
    if (['summon', 'mega_summon', 'demon_lord_summon', 'undead_knight_summon', 'beast_king_summon', 'great_spirit_summon'].includes(skillId)) {
        const color = skillColor || 0x9370db;
        pixelRing(scene, startX, startY, 34, color, count(12), 430, 3);
        pixelRing(scene, startX, startY, 22, 0xffffff, count(8), 300, 2);
        pixelBurst(scene, startX, startY, color, count(skillId === 'demon_lord_summon' ? 14 : 8), 38, 520, 4);
        return true;
    }

    // 突撃命令：旗印のピクセルと前方へ走る指揮波。
    if (skillId === 'command_attack') {
        const flag = scene.add.rectangle(startX, startY - 22, 3, 22, 0xffd700).setDepth(effectDepth(startY));
        const pennant = scene.add.rectangle(startX + 6, startY - 28, 11, 7, 0xffd700).setDepth(effectDepth(startY));
        scene.tweens.add({ targets: [flag, pennant], alpha: 0, y: '-=8', duration: 450, onComplete: () => { flag.destroy(); pennant.destroy(); } });
        pixelRing(scene, startX, startY, 55, 0xffd700, count(12), 380, 3);
        return true;
    }

    // 支援系は強化内容ごとに輪郭を変える。範囲を覆わず、対象位置の短い合図に留める。
    if (['attack_buff', 'defense_buff', 'speed_buff', 'summon_boost', 'heal', 'holy_radiance', 'blessing', 'benediction', 'purifying_ward', 'arcane_ward', 'fortress_aura', 'rune_shield', 'sanctuary', 'holy_sanctuary', 'guard', 'iron_defense', 'mana_shield', 'armor_reinforce', 'artisan_aura', 'overclock_forge', 'war_cry', 'spike_guard', 'primal_roar', 'wind_veil'].includes(skillId)) {
        const targetColor = skillId === 'attack_buff' || skillId === 'benediction' ? 0xf97316
            : ['defense_buff', 'arcane_ward', 'fortress_aura', 'rune_shield', 'guard', 'iron_defense', 'mana_shield', 'armor_reinforce', 'spike_guard'].includes(skillId) ? 0x60a5fa
                : skillId === 'speed_buff' ? 0x67e8f9
                    : skillId === 'purifying_ward' ? 0xe2e8f0 : (skillColor || 0x86efac);
        const radius = Math.max(26, Math.min(actualRange * 0.35, 76));
        const sides = ['guard', 'iron_defense', 'mana_shield', 'armor_reinforce', 'spike_guard', 'rune_shield'].includes(skillId) ? 8 : 14;
        pixelRing(scene, startX, startY, radius, targetColor, count(sides), 520, 3);
        if (['spike_guard', 'war_cry', 'primal_roar'].includes(skillId)) {
            for (let i = 0; i < count(8); i++) {
                const angle = i * Math.PI / 4;
                const spikeY = startY + Math.sin(angle) * radius * 0.65;
                const spike = scene.add.rectangle(startX + Math.cos(angle) * radius * 0.65, spikeY, 4, 14, targetColor).setRotation(angle).setDepth(effectDepth(spikeY));
                scene.tweens.add({ targets: spike, alpha: 0, scaleY: 0.4, duration: 380, onComplete: () => spike.destroy() });
            }
        }
        pixelBurst(scene, startX, startY, targetColor, count(skillId === 'purifying_ward' ? 12 : 7), 34, 460, 3);
        return true;
    }

    // 直線・扇状の飛翔体は形を分け、発射体と着弾の両方を短く見せる。
    const projectileProfiles = {
        fireball: { color: 0xff7a24, w: 9, h: 9, trail: 6, impact: 0xffb347 },
        big_fireball: { color: 0xff4d1a, w: 15, h: 15, trail: 8, impact: 0xff6b22 },
        ice_needle: { color: 0x9deaff, w: 4, h: 13, trail: 3, fan: 3, impact: 0x7dd3fc },
        flame_lance: { color: 0xff6b22, w: 5, h: 18, trail: 7, impact: 0xffa63d },
        dragon_breath: { color: 0xff5a1f, w: 10, h: 10, trail: 8, fan: 5, impact: 0xffa12e },
        explosive_arrow: { color: 0xff9b21, w: 4, h: 15, trail: 4, impact: 0xff5a1f, explosion: true },
        piercing_shot: { color: 0xe2e8f0, w: 3, h: 20, trail: 2, impact: 0xffffff },
        headshot: { color: 0xff5757, w: 3, h: 24, trail: 2, impact: 0xffd166 },
        multi_shot: { color: 0x84cc16, w: 3, h: 14, trail: 2, fan: 5, impact: 0xa3e635 },
        gale_arrow: { color: 0x7dd3fc, w: 3, h: 16, trail: 4, impact: 0xbae6fd },
        holy_arrow: { color: 0xfef3a5, w: 4, h: 15, trail: 5, impact: 0xffffff },
        acid_spray: { color: 0x84cc16, w: 6, h: 9, trail: 4, fan: 3, impact: 0xa3e635 },
        explosive_flask: { color: 0x84cc16, w: 7, h: 9, trail: 3, impact: 0xf97316, explosion: true },
        spirit_bolt: { color: 0xd8b4fe, w: 8, h: 8, trail: 5, impact: 0xf0abfc },
        spirit_lance: { color: 0xf0f9ff, w: 5, h: 18, trail: 5, impact: 0xc4b5fd },
        curse_bolt: { color: 0x7e22ce, w: 7, h: 7, trail: 5, impact: 0xc084fc },
        death_bolt: { color: 0x475569, w: 8, h: 8, trail: 5, impact: 0xa3e635 },
        shadow_bolt: { color: 0x581c87, w: 8, h: 8, trail: 5, impact: 0xc084fc },
        quick_draw: { color: 0xfef3c7, w: 3, h: 20, trail: 2, impact: 0xffd166 },
        rapid_fire: { color: 0x86efac, w: 3, h: 12, trail: 2, fan: 3, impact: 0x4ade80 },
        sonic_wave: { color: 0x67e8f9, w: 14, h: 5, trail: 5, impact: 0xa5f3fc },
    };
    const profile = projectileProfiles[skillId];
    if (profile) {
        const shots = profile.fan || 1;
        for (let i = 0; i < shots; i++) {
            const offset = shots === 1 ? 0 : (i - (shots - 1) / 2) * 0.16;
            const angle = ctx.rot + offset;
            const vx = Math.cos(angle), vy = Math.sin(angle);
            const projectile = scene.add.rectangle(startX + vx * 16, startY + vy * 16, profile.w, profile.h, profile.color).setRotation(angle).setDepth(effectDepth(startY + vy * 16));
            const destX = startX + vx * actualRange;
            const destY = startY + vy * actualRange;
            for (let t = 1; t <= (lowSpec ? Math.max(2, profile.trail - 2) : profile.trail); t++) {
                const dot = scene.add.rectangle(startX + vx * (t * 12), startY + vy * (t * 12), 3, 3, profile.color, 0.7).setDepth(effectDepth(startY + vy * (t * 12)));
                scene.time.delayedCall(100 + t * 22, () => { if (dot.active) scene.tweens.add({ targets: dot, alpha: 0, duration: 160, onComplete: () => dot.destroy() }); });
            }
            scene.tweens.add({ targets: projectile, x: destX, y: destY, depth: effectDepth(destY), duration: skillId === 'quick_draw' || skillId === 'headshot' ? 135 : 290, onComplete: () => {
                projectile.destroy();
                pixelBurst(scene, destX, destY, profile.impact, count(profile.explosion ? 12 : 5), profile.explosion ? 42 : 20, 320, 3);
                if (profile.explosion) pixelRing(scene, destX, destY, 45, profile.impact, count(12), 350, 3);
            } });
        }
        return true;
    }

    if (skillId === 'chain_lightning' || skillId === 'thunder_judgment') {
        const hops = skillId === 'chain_lightning' ? 4 : 1;
        let lastX = startX, lastY = startY;
        for (let i = 1; i <= hops; i++) {
            const nextX = startX + vec.x * (Math.min(actualRange, 180) * i / hops) + Phaser.Math.Between(-9, 9);
            const nextY = startY + vec.y * (Math.min(actualRange, 180) * i / hops) + Phaser.Math.Between(-9, 9);
            const boltY = (lastY + nextY) / 2;
            const bolt = scene.add.rectangle((lastX + nextX) / 2, boltY, Math.hypot(nextX - lastX, nextY - lastY), 3, 0xfef08a).setRotation(Math.atan2(nextY - lastY, nextX - lastX)).setDepth(effectDepth(boltY));
            scene.time.delayedCall((i - 1) * 65, () => {
                if (!bolt.active) return;
                scene.tweens.add({ targets: bolt, alpha: 0, scaleY: 2.6, duration: 180, onComplete: () => bolt.destroy() });
                pixelBurst(scene, nextX, nextY, 0x67e8f9, count(5), 18, 240, 3);
            });
            lastX = nextX; lastY = nextY;
        }
        return true;
    }

    if (skillId === 'thunder_storm') {
        const strikes = lowSpec ? 3 : 5;
        for (let i = 0; i < strikes; i++) {
            const px = startX + Phaser.Math.Between(-65, 65), py = startY + Phaser.Math.Between(-58, 58);
            const bolt = scene.add.rectangle(px, py - 72, 4, 76, 0xfef08a).setDepth(effectDepth(py));
            scene.time.delayedCall(i * 95, () => {
                if (!bolt.active) return;
                scene.tweens.add({ targets: bolt, alpha: 0, scaleX: 2, duration: 190, onComplete: () => bolt.destroy() });
                pixelBurst(scene, px, py, 0x67e8f9, count(5), 20, 220, 3);
            });
        }
        return true;
    }

    if (['dark_nova', 'abyss_storm', 'void_prison', 'wrath_of_the_fallen', 'blood_frenzy'].includes(skillId)) {
        const color = skillId === 'blood_frenzy' ? 0xb91c1c : 0x7e22ce;
        // 暗黒系は中心へ縮む粒子と角ばった外周で「吸引→解放」を表す。
        for (let i = 0; i < count(12); i++) {
            const angle = i * Math.PI * 2 / 12;
            const x = startX + Math.cos(angle) * 64, y = startY + Math.sin(angle) * 64;
            const fragment = scene.add.rectangle(x, y, 4, 4, color).setDepth(effectDepth(y));
            scene.tweens.add({ targets: fragment, x: startX, y: startY, alpha: 0, duration: 230, onComplete: () => {
                fragment.destroy();
                pixelRing(scene, startX, startY, Math.min(actualRange * 0.4, 76), color, count(12), 320, 3);
            } });
        }
        if (skillId === 'void_prison') {
            for (let i = 0; i < 4; i++) {
                const bar = scene.add.rectangle(tx, ty, 3, 48, 0xc084fc).setRotation(i * Math.PI / 4).setDepth(effectDepth(ty));
                scene.tweens.add({ targets: bar, alpha: 0, scaleY: 0.4, duration: 520, delay: i * 45, onComplete: () => bar.destroy() });
            }
        }
        shake(skillId === 'abyss_storm' ? 160 : 90, skillId === 'abyss_storm' ? 0.004 : 0.002);
        return true;
    }

    if (['judgment_light', 'exorcism', 'divine_judgment'].includes(skillId)) {
        const pillar = scene.add.rectangle(tx, ty - 35, skillId === 'judgment_light' ? 10 : 6, 72, 0xfef3a5).setDepth(effectDepth(ty));
        scene.tweens.add({ targets: pillar, scaleX: 2.2, alpha: 0, duration: 350, onComplete: () => pillar.destroy() });
        pixelRing(scene, tx, ty, Math.min(actualRange * 0.28, 54), 0xfacc15, count(12), 400, 3);
        pixelBurst(scene, tx, ty, 0xffffff, count(8), 30, 420, 3);
        return true;
    }

    if (['slash', 'heavy_slash', 'shield_bash', 'hammer_strike', 'guardian_slash', 'smite', 'holy_smash', 'sanctified_strike', 'vengeful_strike', 'dragon_god_slash'].includes(skillId)) {
        const color = skillId === 'dragon_god_slash' ? 0xff7a24 : skillId === 'smite' || skillId === 'holy_smash' || skillId === 'sanctified_strike' ? 0xfef08a : skillColor;
        const blade = scene.add.rectangle(tx, ty, skillId === 'heavy_slash' || skillId === 'dragon_god_slash' ? 62 : 42, skillId === 'heavy_slash' ? 7 : 4, color).setRotation(ctx.rot - 0.58).setDepth(effectDepth(ty));
        scene.tweens.add({ targets: blade, angle: blade.angle + 70, scaleX: 1.15, alpha: 0, duration: skillId === 'heavy_slash' ? 250 : 175, onComplete: () => blade.destroy() });
        pixelBurst(scene, tx, ty, color, count(skillId === 'heavy_slash' || skillId === 'dragon_god_slash' ? 10 : 5), 28, 290, 3);
        if (['heavy_slash', 'shield_bash', 'hammer_strike', 'dragon_god_slash'].includes(skillId)) pixelRing(scene, tx, ty, 35, color, count(10), 280, 3);
        shake(90, skillId === 'dragon_god_slash' ? 0.005 : 0.002);
        return true;
    }

    if (['whirlwind', 'tempest_burst', 'spirit_storm', 'earthquake'].includes(skillId)) {
        const color = skillId === 'spirit_storm' ? 0x60d5e8 : skillId === 'tempest_burst' || skillId === 'whirlwind' ? 0x7dd3fc : 0x9a6b3f;
        const parts = lowSpec ? 3 : 5;
        for (let i = 0; i < parts; i++) {
            const angle = i * Math.PI * 2 / parts;
            const blade = scene.add.rectangle(startX, startY, Math.min(actualRange * 0.55, 80), 4, color).setOrigin(0, 0.5).setRotation(angle).setDepth(effectDepth(startY));
            scene.tweens.add({ targets: blade, angle: angle + 300, alpha: 0, scaleX: 1.15, duration: 460, onComplete: () => blade.destroy() });
        }
        pixelRing(scene, startX, startY, Math.min(actualRange * 0.42, 86), color, count(16), 440, 3);
        return true;
    }

    if (['backstep_shot', 'acrobatic_fire', 'bullet_storm'].includes(skillId)) {
        pixelTrail(scene, startX, startY, { x: -vec.x, y: -vec.y }, skillColor, count(5), 9);
        const bullets = skillId === 'acrobatic_fire' ? 5 : skillId === 'bullet_storm' ? 7 : 1;
        for (let i = 0; i < bullets; i++) {
            const angle = ctx.rot + (i - (bullets - 1) / 2) * 0.08;
            const bullet = scene.add.rectangle(startX, startY, 3, 12, skillColor).setRotation(angle).setDepth(effectDepth(startY));
            scene.tweens.add({ targets: bullet, x: startX + Math.cos(angle) * actualRange, y: startY + Math.sin(angle) * actualRange, duration: 230, onComplete: () => {
                const ix = bullet.x, iy = bullet.y;
                bullet.destroy();
                pixelBurst(scene, ix, iy, skillColor, count(3), 14, 200, 3);
            } });
        }
        return true;
    }

    if (skillId === 'shuriken_storm') {
        const n = lowSpec ? 3 : 5;
        for (let i = 0; i < n; i++) {
            const angle = ctx.rot + (i - (n - 1) / 2) * 0.22;
            const star = scene.add.rectangle(startX, startY, 9, 9, 0xd1d5db).setRotation(Math.PI / 4).setDepth(effectDepth(startY));
            scene.tweens.add({ targets: star, x: startX + Math.cos(angle) * actualRange, y: startY + Math.sin(angle) * actualRange, angle: 765, duration: 300, onComplete: () => {
                const ix = star.x, iy = star.y;
                star.destroy();
                pixelBurst(scene, ix, iy, 0xe5e7eb, count(3), 15, 210, 3);
            } });
        }
        return true;
    }

    if (['soul_drain', 'void_reaver'].includes(skillId)) {
        const color = skillId === 'void_reaver' ? 0xa855f7 : 0x8b5cf6;
        for (let i = 0; i < count(7); i++) {
            const moteY = ty + Phaser.Math.Between(-24, 24);
            const mote = scene.add.rectangle(tx + Phaser.Math.Between(-28, 28), moteY, 4, 4, color).setDepth(effectDepth(moteY));
            scene.tweens.add({ targets: mote, x: startX, y: startY, alpha: 0, duration: 380 + i * 35, onComplete: () => mote.destroy() });
        }
        pixelRing(scene, tx, ty, 34, color, count(10), 350, 3);
        return true;
    }

    if (skillId === 'grave_call') {
        for (let i = 0; i < count(6); i++) {
            const x = tx + Phaser.Math.Between(-45, 45), y = ty + Phaser.Math.Between(-30, 30);
            const hand = scene.add.rectangle(x, y + 18, 5, 18, 0x94a3b8).setDepth(effectDepth(y + 18));
            scene.tweens.add({ targets: hand, y: y - 8, alpha: 0, duration: 360, delay: i * 45, onComplete: () => hand.destroy() });
        }
        pixelRing(scene, tx, ty, Math.min(actualRange * 0.32, 60), 0x64748b, count(12), 400, 3);
        return true;
    }

    if (skillId === 'friend_warp') {
        pixelRing(scene, startX, startY, 36, 0x93c5fd, count(12), 300, 3);
        pixelBurst(scene, startX, startY, 0xffffff, count(10), 32, 380, 3);
        return true;
    }

    // 突進・瞬間移動・後退は残像で移動方向を伝える。
    if (skill.dashDist || skill.blinkDist || skill.backstepDist || ['shadow_assassinate', 'shadow_step', 'utsusemi', 'wild_charge'].includes(skillId)) {
        pixelTrail(scene, startX, startY, vec, skillColor, lowSpec ? 3 : 6, 8);
        pixelBurst(scene, startX, startY, skillColor, count(6), 22, 260, 3);
        if (skillId === 'utsusemi') {
            const log = scene.add.rectangle(startX, startY, 9, 20, 0x8b5a2b).setAngle(90).setDepth(effectDepth(startY));
            scene.tweens.add({ targets: log, scale: 1.4, alpha: 0, duration: 420, onComplete: () => log.destroy() });
        }
        if (skillId === 'shadow_assassinate') {
            pixelBurst(scene, tx, ty, 0x6b21a8, count(10), 30, 280, 3);
            const hit = scene.add.rectangle(tx, ty, 48, 4, 0xd8b4fe).setRotation(ctx.rot).setDepth(effectDepth(ty));
            scene.tweens.add({ targets: hit, scaleX: 1.5, alpha: 0, duration: 160, onComplete: () => hit.destroy() });
            return true;
        }
        // 突進攻撃は残像のあとに専用の斬撃や貫通演出も重ねる。
        if ((skill.dashDist || skillId === 'wild_charge') && ['dash_slash', 'rampage_slash', 'iai_slash', 'judgment_cut', 'dragon_thrust', 'raiton_slash', 'wild_charge'].includes(skillId)) return false;
        return true;
    }

    // 地面を打つ技：段差のある亀裂と、地面に沿って広がる衝撃波。
    if (['ground_smash', 'earthquake', 'colossus_slam', 'grand_slam', 'bulwark_bash'].includes(skillId)) {
        const crackColor = skillId === 'bulwark_bash' ? 0xb7c6d9 : 0x9a6b3f;
        const radius = Math.max(42, Math.min(actualRange, 120));
        for (let i = 0; i < count(skillId === 'earthquake' ? 7 : 4); i++) {
            const angle = (Math.PI * 2 * i / (lowSpec ? 5 : 7)) + Phaser.Math.FloatBetween(-0.13, 0.13);
            const crackY = startY + Math.sin(angle) * radius * 0.42;
            const crack = scene.add.rectangle(startX + Math.cos(angle) * radius * 0.42, crackY, radius * 0.62, 3, crackColor).setRotation(angle).setDepth(effectDepth(crackY, -3));
            crack.setOrigin(0, 0.5);
            scene.tweens.add({ targets: crack, scaleX: 0, alpha: 0, duration: 360, onComplete: () => crack.destroy() });
        }
        pixelRing(scene, startX, startY, radius, crackColor, count(16), 420, 4);
        pixelBurst(scene, startX, startY, 0xd6c3a5, count(10), radius * 0.75, 400, 3);
        shake(130, 0.004);
        return true;
    }

    // Rain and bombardment skills use multiple falling impacts instead of one large flash.
    if (['arrow_rain', 'death_rain', 'storm_volley', 'meteor_swarm', 'arcane_barrage', 'bullet_hell'].includes(skillId)) {
        const isMeteor = skillId === 'meteor_swarm';
        const shots = lowSpec ? 4 : (skillId === 'meteor_swarm' ? 6 : 8);
        for (let i = 0; i < shots; i++) {
            const px = tx + Phaser.Math.Between(-Math.min(actualRange * 0.42, 95), Math.min(actualRange * 0.42, 95));
            const py = ty + Phaser.Math.Between(-Math.min(actualRange * 0.32, 70), Math.min(actualRange * 0.32, 70));
            const projectileY = py - (isMeteor ? 95 : 70);
            const projectile = scene.add.rectangle(px + Phaser.Math.Between(-28, 28), projectileY, isMeteor ? 9 : 3, isMeteor ? 9 : 13, isMeteor ? 0xff7838 : skillColor).setDepth(effectDepth(projectileY));
            projectile.setRotation(isMeteor ? -0.65 : -0.15);
            scene.time.delayedCall(i * (lowSpec ? 55 : 38), () => {
                if (!projectile.active) return;
                scene.tweens.add({ targets: projectile, x: px, y: py, duration: isMeteor ? 260 : 210, onComplete: () => {
                    projectile.destroy();
                    pixelBurst(scene, px, py, isMeteor ? 0xffa34d : skillColor, count(isMeteor ? 8 : 4), isMeteor ? 28 : 14, 250, 3);
                } });
            });
        }
        if (isMeteor) shake(170, 0.004);
        return true;
    }

    // 荒々しい連斬、居合、月影は斬撃の軌道そのものを変え、単一の三日月を使わない。
    if (['dash_slash', 'blade_storm', 'rampage_slash', 'iai_slash', 'judgment_cut', 'moonlit_blade', 'dragon_thrust', 'raiton_slash', 'wild_charge'].includes(skillId)) {
        const colors = skillId === 'raiton_slash' ? [0xfef08a, 0x38bdf8] : skillId === 'moonlit_blade' ? [0xdbeafe, 0x818cf8] : [skillColor, 0xffffff];
        const arcs = skillId === 'blade_storm' || skillId === 'rampage_slash' ? 4 : 2;
        for (let i = 0; i < arcs; i++) {
            scene.time.delayedCall(i * (arcs > 2 ? 75 : 45), () => {
                const slashY = ty + (i % 2 ? 9 : -9);
                const slash = scene.add.rectangle(tx, slashY, Math.max(26, actualRange * 0.48), 4, colors[i % colors.length]).setRotation(ctx.rot + (i % 2 ? 0.48 : -0.48)).setDepth(effectDepth(slashY));
                scene.tweens.add({ targets: slash, scaleX: 1.18, alpha: 0, duration: 180, onComplete: () => slash.destroy() });
                pixelBurst(scene, tx, ty, colors[i % colors.length], count(3), 20, 200, 3);
            });
        }
        if (['iai_slash', 'judgment_cut', 'raiton_slash'].includes(skillId)) shake(110, 0.003);
        return true;
    }

    // 専用分岐のない技にも、属性・対象・範囲を使ったピクセル演出を必ず付ける。
    // IDの安定した値で粒子配置・本数・角度を変えるため、同分類内でも完全な同形にはならない。
    const seed = [...skillId].reduce((value, char) => value + char.charCodeAt(0), 0);
    const vfxType = skill.vfx || (skill.targetType === 'party' || skill.effect?.buffType || skill.effect?.healPower ? 'support'
        : skill.element || (skill.rangeType === 'circle' && actualRange > 120) ? 'blast'
            : skill.rangeType === 'line' || skill.rangeType === 'fan' ? 'projectile' : 'slash');
    if (vfxType === 'support') {
        const n = count(8 + seed % 7);
        pixelRing(scene, startX, startY, 25 + seed % 28, skillColor, n, 420 + seed % 180, 2 + seed % 3);
        pixelBurst(scene, startX, startY, skillColor, count(5 + seed % 5), 30 + seed % 20, 420, 3);
        return true;
    }
    if (vfxType === 'projectile') {
        const shots = skill.rangeType === 'fan' ? Math.min(5, skill.maxTargets || 3) : 1;
        for (let i = 0; i < shots; i++) {
            const angle = rot + (shots > 1 ? (i - (shots - 1) / 2) * 0.13 : 0);
            const px = scene.add.rectangle(startX, startY, 4 + seed % 5, 9 + seed % 9, skillColor).setRotation(angle).setDepth(effectDepth(startY));
            const pxTo = startX + Math.cos(angle) * actualRange, pyTo = startY + Math.sin(angle) * actualRange;
            scene.tweens.add({ targets: px, x: pxTo, y: pyTo, duration: 240 + seed % 100, onComplete: () => {
                px.destroy();
                pixelBurst(scene, pxTo, pyTo, skillColor, count(4), 20 + seed % 18, 260, 3);
            } });
        }
        return true;
    }
    if (vfxType === 'blast') {
        const radius = Math.min(actualRange * (0.28 + (seed % 4) * 0.04), 100);
        const shards = count(10 + seed % 8);
        pixelRing(scene, tx, ty, radius, skillColor, shards, 330 + seed % 150, 2 + seed % 3);
        pixelBurst(scene, tx, ty, skillColor, count(7 + seed % 6), radius * 0.7, 350, 3);
        if (skill.element === 'fire') pixelBurst(scene, tx, ty - 12, 0xffa34d, count(5), radius * 0.5, 440, 3);
        if (skill.element === 'water') pixelBurst(scene, tx, ty, 0x9deaff, count(5), radius * 0.6, 500, 3);
        shake(75 + seed % 55, 0.0015 + (seed % 3) * 0.0005);
        return true;
    }

    const arcs = skill.multiHits ? Math.min(skill.multiHits, 5) : 1 + seed % 3;
    for (let i = 0; i < arcs; i++) {
        scene.time.delayedCall(i * 50, () => {
            const lineY = ty + (i % 2 ? 7 : -7);
            const line = scene.add.rectangle(tx, lineY, 28 + seed % 38, 3 + seed % 3, skillColor).setRotation(rot + ((seed % 7) - 3) * 0.11 + i * 0.19).setDepth(effectDepth(lineY));
            scene.tweens.add({ targets: line, scaleX: 1.2, alpha: 0, duration: 190 + seed % 80, onComplete: () => line.destroy() });
            pixelBurst(scene, tx, ty, skillColor, count(3), 18, 220, 3);
        });
    }
    return true;
}

// ==========================================
// ⚔️ 1. 近接・剣撃・突進系エフェクト (slash)
// ==========================================
function playSlashEffect(ctx) {
    const { scene, skill, skillId, direction, vec, vertical, rot, startX, startY, actualRange, effectScale, lowSpec, skillColor } = ctx;
    const slashColor = skill.vfxOptions?.slashColor ?? skillColor;

    // A. 連撃技 / 乱舞技（blade_storm, rampage_slash 等）
    if (skillId === 'blade_storm' || skillId === 'rampage_slash') {
        const strikes = [
            { angle: -30, delay: 0, dy: -10 },
            { angle: 35, delay: 90, dy: 10 },
            { angle: -60, delay: 180, dy: 0 },
            { angle: 45, delay: 270, dy: -5 },
        ];
        strikes.forEach(({ angle, delay, dy }) => {
            scene.time.delayedCall(delay, () => {
                if (scene.textures.exists('vfx_crescent')) {
                    const slash = scene.add.image(startX + vec.x * (50 * effectScale), startY + vec.y * (50 * effectScale) + dy, 'vfx_crescent');
                    slash.setTint(slashColor).setScale(direction * 1.4 * effectScale, 1.4 * effectScale).setAngle(vertical ? Phaser.Math.RadToDeg(rot) + angle : direction * angle);
                    slash.setBlendMode('ADD');
                    scene.tweens.add({
                        targets: slash,
                        scaleX: direction * 2.2 * effectScale,
                        scaleY: 2.0 * effectScale,
                        alpha: 0,
                        duration: 180,
                        onComplete: () => slash.destroy()
                    });
                }
                ctx.createBurst(slashColor, 6, 140, 'vfx_spark');
            });
        });
        return;
    }

    // B. 超高速居合・突進一閃（iai_slash, judgment_cut, raiton_slash, dash_slash, dragon_thrust）
    if (skill.dashDist || skillId === 'iai_slash' || skillId === 'judgment_cut' || skillId === 'raiton_slash') {
        const hitX = startX + (vec.x * actualRange / 2);
        const hitY = startY + (vec.y * actualRange / 2);

        // 鋭い光の閃光ビームライン（縦・斜め向きなら進行方向へ回転）
        const flashLine = scene.add.rectangle(hitX, hitY, actualRange * 1.1, 4 * effectScale, 0xffffff).setOrigin(0.5);
        flashLine.setRotation(rot);
        flashLine.setBlendMode('ADD');
        scene.tweens.add({
            targets: flashLine,
            scaleY: 12 * effectScale,
            alpha: 0,
            duration: 220,
            onComplete: () => flashLine.destroy()
        });

        // 軌道上の三日月衝撃波
        if (scene.textures.exists('vfx_crescent')) {
            const crescent = scene.add.image(hitX, hitY, 'vfx_crescent');
            crescent.setTint(slashColor).setScale(direction * 1.8 * effectScale, 1.8 * effectScale).setAngle(vertical ? Phaser.Math.RadToDeg(rot) : direction * -15);
            crescent.setBlendMode('ADD');
            scene.tweens.add({
                targets: crescent,
                scaleX: direction * 2.6 * effectScale,
                scaleY: 2.6 * effectScale,
                alpha: 0,
                duration: 250,
                onComplete: () => crescent.destroy()
            });
        }

        // 雷属性（raiton_slash）なら放電スパーク、その他は火花
        const sparkTex = (skill.element === 'thunder') ? 'vfx_spark' : 'vfx_flare';
        ctx.createBurst(slashColor, 16, 200, sparkTex);

        // 画面揺れ（居合・絶影の重み）
        if (!ctx.isRemote && !lowSpec && skill.vfxOptions?.shake !== false) scene.cameras.main.shake(120, 0.006 * effectScale);
        return;
    }

    // C. 円範囲回転斬撃（whirlwind, spike_guard, guardian_slash 等）
    if (skill.rangeType === 'circle') {
        if (scene.textures.exists('vfx_ring')) {
            const ring = scene.add.image(startX, startY, 'vfx_ring').setTint(slashColor).setScale(0.3);
            ring.setBlendMode('ADD');
            scene.tweens.add({
                targets: ring,
                scale: (actualRange / 26),
                alpha: 0,
                duration: 320,
                onComplete: () => ring.destroy()
            });
        }

        if (scene.textures.exists('vfx_crescent')) {
            // 双刃の回転ブレード
            for (let i = 0; i < 2; i++) {
                const angle = i * 180;
                const blade = scene.add.image(startX, startY, 'vfx_crescent');
                blade.setTint(slashColor).setScale(1.6 * effectScale).setAngle(angle);
                blade.setBlendMode('ADD');
                scene.tweens.add({
                    targets: blade,
                    angle: angle + 360,
                    scale: 2.4 * effectScale,
                    alpha: 0,
                    duration: 300,
                    onComplete: () => blade.destroy()
                });
            }
        }

        ctx.createBurst(slashColor, 15, 160, 'vfx_spark');
        return;
    }

    // D. 通常の単発・直線スラッシュ
    const hitX = startX + (vec.x * actualRange / 2);
    const hitY = startY + (vec.y * actualRange / 2);
    if (scene.textures.exists('vfx_crescent')) {
        const crescent = scene.add.image(hitX, hitY, 'vfx_crescent');
        crescent.setTint(slashColor).setScale(direction * 1.5 * effectScale, 1.5 * effectScale).setAngle(vertical ? Phaser.Math.RadToDeg(rot) : direction * -25);
        crescent.setBlendMode('ADD');
        scene.tweens.add({
            targets: crescent,
            scaleX: direction * 2.2 * effectScale,
            scaleY: 2.2 * effectScale,
            alpha: 0,
            duration: 200,
            onComplete: () => crescent.destroy()
        });
    } else {
        const slashLine = scene.add.rectangle(hitX, hitY, actualRange, 10 * effectScale, slashColor).setOrigin(0.5);
        slashLine.setRotation(rot);
        scene.tweens.add({ targets: slashLine, alpha: 0, scaleY: 8, duration: 200, onComplete: () => slashLine.destroy() });
    }
    ctx.createBurst(slashColor, 8, 120, 'vfx_spark');
}

// ==========================================
// 💥 2. 魔法範囲・爆発系エフェクト (blast)
// ==========================================
function playMagicBlastEffect(ctx) {
    const { scene, skill, skillId, isRemote, remoteScale, direction, startX, startY, actualRange, effectScale, skillColor } = ctx;
    const color = skill.color || 0xff4500;
    const targetX = (skill.rangeType === 'circle') ? startX : startX + (direction * 140 * effectScale);
    const element = skill.element;

    // --- A. 雷属性（落雷・チェインライトニング・サンダーストーム） ---
    if (element === 'thunder' || skillId.includes('thunder') || skillId === 'chain_lightning') {
        const boltGraphics = scene.add.graphics();
        boltGraphics.setBlendMode('ADD');

        // 上空から目標地点へジグザグの落雷を描画
        const topY = targetY(scene, startY) - 300;
        const steps = 6;
        let curX = targetX + Phaser.Math.Between(-30, 30);
        let curY = topY;

        boltGraphics.lineStyle(4 * effectScale, 0xffffff, 1.0);
        boltGraphics.beginPath();
        boltGraphics.moveTo(curX, curY);

        for (let i = 1; i <= steps; i++) {
            const nextY = topY + (startY - topY) * (i / steps);
            const nextX = (i === steps) ? targetX : targetX + Phaser.Math.Between(-40, 40);
            boltGraphics.lineTo(nextX, nextY);
            curX = nextX; curY = nextY;
        }
        boltGraphics.strokePath();

        // 外周の青白いグローライン
        boltGraphics.lineStyle(10 * effectScale, 0x00ffff, 0.6);
        boltGraphics.strokePath();

        scene.tweens.add({
            targets: boltGraphics,
            alpha: 0,
            duration: 250,
            onComplete: () => boltGraphics.destroy()
        });

        // 落雷着弾の地面フラッシュ＋火花
        if (scene.textures.exists('vfx_ring')) {
            const ring = scene.add.image(targetX, startY, 'vfx_ring').setTint(0x00ffff).setScale(0.2);
            ring.setBlendMode('ADD');
            scene.tweens.add({ targets: ring, scale: actualRange / 24, alpha: 0, duration: 300, onComplete: () => ring.destroy() });
        }

        const emitter = scene.add.particles(targetX, startY, scene.textures.exists('vfx_spark') ? 'vfx_spark' : 'water', {
            speed: { min: 80 * effectScale, max: 260 * effectScale },
            scale: { start: 0.8 * effectScale, end: 0 },
            alpha: { start: 1, end: 0 },
            lifespan: 400,
            blendMode: 'ADD',
            tint: 0x00ffff,
            quantity: Math.max(1, Math.ceil(18 * effectScale * remoteScale))
        });
        scene.time.delayedCall(400, () => emitter.destroy());

        if (!isRemote && !isLowSpecMode(scene) && skill.vfxOptions?.shake !== false) {
            scene.cameras.main.flash(70, 200, 240, 255);
            scene.cameras.main.shake(180, 0.008 * effectScale);
        }
        return;
    }

    // --- B. 闇属性・深淵（ブラックホール収縮 → 破滅爆散） ---
    if (element === 'dark' || skillId === 'abyss_storm' || skillId === 'dark_nova') {
        // 1. ブラックホール吸引オーブ
        const hole = scene.add.circle(targetX, startY, 40 * effectScale, 0x110022, 0.9);
        const holeAura = scene.add.circle(targetX, startY, 48 * effectScale, 0x7700aa, 0.6);
        holeAura.setBlendMode('ADD');

        scene.tweens.add({
            targets: [hole, holeAura],
            scale: 0.1,
            duration: 220,
            ease: 'Quad.easeIn',
            onComplete: () => {
                hole.destroy();
                holeAura.destroy();

                // 2. 収縮直後のド派手な暗黒爆散！
                if (scene.textures.exists('vfx_ring')) {
                    const darkRing = scene.add.image(targetX, startY, 'vfx_ring').setTint(0xaa00ff).setScale(0.2);
                    darkRing.setBlendMode('ADD');
                    scene.tweens.add({ targets: darkRing, scale: actualRange / 20, alpha: 0, duration: 450, onComplete: () => darkRing.destroy() });
                }

                const darkEmitter = scene.add.particles(targetX, startY, scene.textures.exists('vfx_flare') ? 'vfx_flare' : 'water', {
                    speed: { min: 60 * effectScale, max: 240 * effectScale },
                    scale: { start: 0.9 * effectScale, end: 0 },
                    alpha: { start: 1, end: 0 },
                    lifespan: 550,
                    blendMode: 'ADD',
                    tint: 0x8800ff,
                    quantity: Math.max(1, Math.ceil(20 * effectScale * remoteScale))
                });
                scene.time.delayedCall(550, () => darkEmitter.destroy());

                if (!isRemote && !isLowSpecMode(scene) && skill.vfxOptions?.shake !== false) scene.cameras.main.shake(250, 0.01 * effectScale);
            }
        });
        return;
    }

    // --- C. 氷属性（氷柱隆起 → ダイヤモンドダスト粉砕） ---
    if (element === 'water' || skillId.includes('ice')) {
        const iceGfx = scene.add.graphics();
        iceGfx.fillStyle(0xdff9fb, 0.9);
        iceGfx.lineStyle(2, 0x38bdf8, 1);

        // 放射状の氷柱トゲを描画
        const spikeCount = 5;
        for (let i = 0; i < spikeCount; i++) {
            const angle = (i * (Math.PI * 2 / spikeCount)) + Phaser.Math.FloatBetween(-0.2, 0.2);
            const dist = 30 * effectScale;
            const sx = targetX + Math.cos(angle) * dist;
            const sy = startY + Math.sin(angle) * dist;

            iceGfx.beginPath();
            iceGfx.moveTo(targetX, startY);
            iceGfx.lineTo(sx - 10, sy);
            iceGfx.lineTo(sx, sy - 40 * effectScale);
            iceGfx.lineTo(sx + 10, sy);
            iceGfx.closePath();
            iceGfx.fillPath();
            iceGfx.strokePath();
        }

        scene.tweens.add({
            targets: iceGfx,
            alpha: 0,
            scaleY: 1.3,
            duration: 350,
            onComplete: () => iceGfx.destroy()
        });

        // ダイヤモンドダスト飛散
        const crysTex = scene.textures.exists('vfx_crystal') ? 'vfx_crystal' : 'water';
        const iceEmitter = scene.add.particles(targetX, startY, crysTex, {
            speed: { min: 40 * effectScale, max: 180 * effectScale },
            scale: { start: 0.7 * effectScale, end: 0 },
            alpha: { start: 1, end: 0 },
            lifespan: 500,
            blendMode: 'ADD',
            tint: 0x38bdf8,
            quantity: Math.max(1, Math.ceil(16 * effectScale * remoteScale))
        });
        scene.time.delayedCall(500, () => iceEmitter.destroy());
        return;
    }

    // --- D. 炎属性（火柱噴射・爆炎ドーム） ---
    if (element === 'fire' || skillId.includes('fire') || skillId === 'dragon_breath') {
        if (scene.textures.exists('vfx_magic_circle')) {
            const mc = scene.add.image(targetX, startY, 'vfx_magic_circle').setTint(0xff3300).setScale(actualRange / 130).setAlpha(0.8);
            mc.setBlendMode('ADD');
            scene.tweens.add({ targets: mc, angle: 90, alpha: 0, duration: 400, onComplete: () => mc.destroy() });
        }

        // 吹き上がる火炎ドーム
        const blastDome = scene.add.circle(targetX, startY, 15 * effectScale, 0xff5500, 0.85);
        blastDome.setBlendMode('ADD');
        scene.tweens.add({
            targets: blastDome,
            scale: actualRange / 12,
            alpha: 0,
            duration: 450,
            onComplete: () => blastDome.destroy()
        });

        // 上昇気流で舞い上がる火の粉パーティクル
        const fireEmitter = scene.add.particles(targetX, startY, scene.textures.exists('vfx_flare') ? 'vfx_flare' : 'water', {
            speedX: { min: -100 * effectScale, max: 100 * effectScale },
            speedY: { min: -240 * effectScale, max: -40 * effectScale },
            scale: { start: 0.9 * effectScale, end: 0 },
            alpha: { start: 1, end: 0 },
            lifespan: 600,
            blendMode: 'ADD',
            tint: [0xffffff, 0xffbb00, 0xff3300],
            quantity: Math.max(1, Math.ceil(22 * effectScale * remoteScale))
        });
        scene.time.delayedCall(600, () => fireEmitter.destroy());

        if (!isRemote && !isLowSpecMode(scene) && skill.vfxOptions?.shake !== false) scene.cameras.main.shake(200, 0.007 * effectScale);
        return;
    }

    // --- E. 光属性（天より降り注ぐ聖なる光柱） ---
    if (element === 'light' || skillId === 'judgment_light') {
        const pillar = scene.add.rectangle(targetX, startY - 150, 45 * effectScale, 300, 0xfef08a, 0.85);
        pillar.setBlendMode('ADD');
        scene.tweens.add({
            targets: pillar,
            scaleX: 1.8,
            alpha: 0,
            duration: 500,
            onComplete: () => pillar.destroy()
        });

        if (scene.textures.exists('vfx_magic_circle')) {
            const mc = scene.add.image(targetX, startY, 'vfx_magic_circle').setTint(0xfacc15).setScale(actualRange / 120).setAlpha(0.9);
            mc.setBlendMode('ADD');
            scene.tweens.add({ targets: mc, angle: 120, alpha: 0, duration: 600, onComplete: () => mc.destroy() });
        }

        const lightEmitter = scene.add.particles(targetX, startY, scene.textures.exists('vfx_spark') ? 'vfx_spark' : 'water', {
            speedX: { min: -60 * effectScale, max: 60 * effectScale },
            speedY: { min: -180 * effectScale, max: -30 * effectScale },
            scale: { start: 0.7 * effectScale, end: 0 },
            alpha: { start: 1, end: 0 },
            lifespan: 600,
            blendMode: 'ADD',
            tint: 0xfef08a,
            quantity: Math.max(1, Math.ceil(15 * effectScale * remoteScale))
        });
        scene.time.delayedCall(600, () => lightEmitter.destroy());
        return;
    }

    // --- F. 汎用・物理衝撃波爆発 ---
    if (scene.textures.exists('vfx_ring')) {
        const ring = scene.add.image(targetX, startY, 'vfx_ring').setTint(color).setScale(0.2);
        ring.setBlendMode('ADD');
        scene.tweens.add({ targets: ring, scale: actualRange / 22, alpha: 0, duration: 400, onComplete: () => ring.destroy() });
    }

    const emitter = scene.add.particles(targetX, startY, scene.textures.exists('vfx_flare') ? 'vfx_flare' : 'water', {
        speed: { min: 50 * effectScale, max: 200 * effectScale },
        scale: { start: 0.7 * effectScale, end: 0 },
        alpha: { start: 1, end: 0 },
        lifespan: 500,
        blendMode: 'ADD',
        tint: color,
        quantity: Math.max(1, Math.ceil(15 * effectScale * remoteScale))
    });
    scene.time.delayedCall(500, () => emitter.destroy());
}

// 画面上部座標ヘルパー
function targetY(scene, y) {
    return scene.cameras?.main?.scrollY || (y - 200);
}

// ==========================================
// 🏹 3. 遠距離射撃・弾幕・手裏剣 (projectile)
// ==========================================
function playProjectileEffect(ctx) {
    const { scene, skill, skillId, direction, vec, rot, startX, startY, actualRange, effectScale, remoteScale, skillColor } = ctx;
    const color = skillColor;
    const targetX = startX + (vec.x * actualRange);
    const aimTargetY = startY + (vec.y * actualRange);

    // A. ガンスリンガー銃弾（マズルフラッシュ＋超高速ビーム弾道＋火花着弾）
    if (skillId === 'quick_draw' || skillId === 'bullet_storm' || skillId === 'acrobatic_fire' || skillId === 'bullet_hell') {
        // マズルフラッシュ
        if (scene.textures.exists('vfx_spark')) {
            const muzz = scene.add.image(startX + vec.x * 16, startY + vec.y * 16, 'vfx_spark').setTint(0xffea00).setScale(0.8);
            muzz.setBlendMode('ADD');
            scene.tweens.add({ targets: muzz, scale: 1.4, alpha: 0, duration: 90, onComplete: () => muzz.destroy() });
        }

        // 高速ビーム光弾
        const bullet = scene.add.rectangle(startX + vec.x * 20, startY + vec.y * 20, 35 * effectScale, 4 * effectScale, 0xfff0aa);
        bullet.setRotation(rot);
        bullet.setBlendMode('ADD');
        scene.tweens.add({
            targets: bullet,
            x: targetX,
            y: aimTargetY,
            duration: 160,
            onComplete: () => {
                bullet.destroy();
                // 着弾火花
                showHitEffect(scene, targetX, aimTargetY, 0xffbb00);
            }
        });
        return;
    }

    // B. ニンジャ手裏剣乱舞（shuriken_storm）
    if (skillId === 'shuriken_storm') {
        const count = 5;
        for (let i = 0; i < count; i++) {
            const spreadAngle = (i - 2) * 12;
            const rad = rot + Phaser.Math.DegToRad(spreadAngle);
            const dist = actualRange * Phaser.Math.FloatBetween(0.85, 1.05);
            const destX = startX + Math.cos(rad) * dist;
            const destY = startY + Math.sin(rad) * dist;

            const shuriken = scene.add.image(startX, startY, scene.textures.exists('vfx_spark') ? 'vfx_spark' : 'water');
            shuriken.setTint(0xcccccc).setScale(0.7 * effectScale);
            scene.tweens.add({
                targets: shuriken,
                x: destX,
                y: destY,
                angle: 720,
                duration: 280,
                onComplete: () => shuriken.destroy()
            });
        }
        return;
    }

    // C. 弓矢・ボルト（arrow_rain, piercing_shot 等）
    const arrow = scene.add.rectangle(startX, startY, 32 * effectScale, 3 * effectScale, color).setOrigin(0.5);
    arrow.setRotation(rot);
    arrow.setBlendMode('ADD');

    // トレイルパーティクル
    const trail = scene.add.particles(startX, startY, scene.textures.exists('vfx_flare') ? 'vfx_flare' : 'water', {
        follow: arrow,
        speed: 10,
        scale: { start: 0.3 * effectScale, end: 0 },
        alpha: { start: 0.7, end: 0 },
        lifespan: 150,
        blendMode: 'ADD',
        tint: color
    });

    scene.tweens.add({
        targets: arrow,
        x: targetX,
        y: aimTargetY,
        duration: 350,
        onComplete: () => {
            arrow.destroy();
            trail.destroy();
            showHitEffect(scene, targetX, aimTargetY, color);
        }
    });
}

// ==========================================
// 🕊️ 4. 回復・聖域・バフ・結界系 (support)
// ==========================================
function playSupportEffect(ctx) {
    const { scene, skill, skillId, startX, startY, actualRange, effectScale, remoteScale, skillColor } = ctx;
    const color = skillColor;

    // A. 聖域結界（sanctuary, holy_sanctuary）: 地面に定着する神聖魔方陣＋光のドーム
    if (skillId === 'sanctuary' || skillId === 'holy_sanctuary') {
        if (scene.textures.exists('vfx_magic_circle')) {
            const mc = scene.add.image(startX, startY, 'vfx_magic_circle').setTint(0xa7f3d0).setScale(actualRange / 110).setAlpha(0.85);
            mc.setBlendMode('ADD');
            scene.tweens.add({
                targets: mc,
                angle: 360,
                alpha: 0,
                duration: 2500,
                onComplete: () => mc.destroy()
            });
        }

        // 光のドーム境界リング
        if (scene.textures.exists('vfx_ring')) {
            const ring = scene.add.image(startX, startY, 'vfx_ring').setTint(0x6ee7b7).setScale(actualRange / 28).setAlpha(0.7);
            ring.setBlendMode('ADD');
            scene.tweens.add({
                targets: ring,
                alpha: 0,
                duration: 2000,
                onComplete: () => ring.destroy()
            });
        }

        // 昇華する癒しの光粒
        const healParticles = scene.add.particles(startX, startY, scene.textures.exists('vfx_flare') ? 'vfx_flare' : 'water', {
            x: { min: -actualRange * 0.7, max: actualRange * 0.7 },
            speedY: { min: -100 * effectScale, max: -40 * effectScale },
            scale: { start: 0.5 * effectScale, end: 0 },
            alpha: { start: 0.8, end: 0 },
            lifespan: 900,
            blendMode: 'ADD',
            tint: [0xa7f3d0, 0x6ee7b7, 0xffffff],
            quantity: Math.max(1, Math.ceil(8 * effectScale * remoteScale))
        });
        scene.time.delayedCall(2000, () => healParticles.destroy());
        return;
    }

    // B. ブレスオーラ（blessing）: 黄金の神聖魔方陣＋きらめく星のシャワー
    if (skillId === 'blessing') {
        if (scene.textures.exists('vfx_magic_circle')) {
            const mc = scene.add.image(startX, startY, 'vfx_magic_circle').setTint(0xfacc15).setScale(actualRange / 120).setAlpha(0.9);
            mc.setBlendMode('ADD');
            scene.tweens.add({ targets: mc, angle: 180, alpha: 0, duration: 1500, onComplete: () => mc.destroy() });
        }

        const blessEmitter = scene.add.particles(startX, startY, scene.textures.exists('vfx_spark') ? 'vfx_spark' : 'water', {
            x: { min: -actualRange * 0.6, max: actualRange * 0.6 },
            speedY: { min: -80 * effectScale, max: 20 * effectScale },
            scale: { start: 0.7 * effectScale, end: 0 },
            alpha: { start: 1, end: 0 },
            lifespan: 800,
            blendMode: 'ADD',
            tint: 0xfacc15,
            quantity: Math.max(1, Math.ceil(12 * effectScale * remoteScale))
        });
        scene.time.delayedCall(1200, () => blessEmitter.destroy());
        return;
    }

    // C. マナシールド（mana_shield）: シアンブルーの六角バリアオーラ
    if (skillId === 'mana_shield') {
        const shieldRing = scene.add.circle(startX, startY, 32, 0x38bdf8, 0.4);
        shieldRing.setStrokeStyle(3, 0x00ffff, 0.9);
        shieldRing.setBlendMode('ADD');
        scene.tweens.add({
            targets: shieldRing,
            scale: 1.4,
            alpha: 0,
            duration: 600,
            onComplete: () => shieldRing.destroy()
        });
        ctx.createBurst(0x38bdf8, 10, 80, 'vfx_flare');
        return;
    }

    // D. 通常回復・バフ（heal 等）
    if (scene.textures.exists('vfx_ring')) {
        const ring = scene.add.image(startX, startY, 'vfx_ring').setTint(color).setScale(0.3);
        ring.setBlendMode('ADD');
        scene.tweens.add({ targets: ring, scale: actualRange / 24, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
    }

    const emitter = scene.add.particles(startX, startY + 15, scene.textures.exists('vfx_flare') ? 'vfx_flare' : 'water', {
        speedY: { min: -140 * effectScale, max: -40 * effectScale },
        speedX: { min: -25 * effectScale, max: 25 * effectScale },
        scale: { start: 0.6 * effectScale, end: 0 },
        alpha: { start: 0.85, end: 0 },
        lifespan: 750,
        blendMode: 'ADD',
        tint: color,
        quantity: Math.max(1, Math.ceil(10 * effectScale * remoteScale))
    });
    scene.time.delayedCall(750, () => emitter.destroy());
}

// 演出タイプ名 → 再生関数対応表
const VFX_PLAYERS = {
    slash: playSlashEffect,
    blast: playMagicBlastEffect,
    projectile: playProjectileEffect,
    support: playSupportEffect,
};
