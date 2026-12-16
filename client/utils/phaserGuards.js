/**
 * Phaser の破棄済みオブジェクトに対する後追い更新を無害化する安全弁。
 *
 * シーン再起動・ウィンドウの作り直し・通信コールバックなどで、破棄済みの Text に
 * setText() / setStyle() が届くと、Phaser 内部で Frame.data が null になっており
 *   "Uncaught TypeError: Cannot read properties of null (reading 'cut')"
 * が発生する。破棄済みなら何もしないようにして、ゲーム全体が止まらないようにする。
 */
const P = typeof Phaser !== 'undefined' ? Phaser : null;

// 原因調査用：破棄済みオブジェクトへの更新を握りつぶしたとき、最初の数回だけ呼び出し元を警告に出す
let warnCount = 0;
function warnOnce(what) {
    if (warnCount >= 5) return;
    warnCount += 1;
    console.warn(`[phaserGuards] 破棄済みの ${what} への更新を無視しました。呼び出し元:`, new Error().stack);
}

if (P && !P.__destroyedGuardInstalled) {
    P.__destroyedGuardInstalled = true;

    // 破棄済みの Text は再描画しない（プールに戻った canvas を壊さないためにも早期 return）
    const textProto = P.GameObjects?.Text?.prototype;
    if (textProto && textProto.updateText) {
        const origUpdateText = textProto.updateText;
        textProto.updateText = function () {
            if (!this.scene || !this.frame || !this.frame.data) { warnOnce('Text'); return this; }
            return origUpdateText.apply(this, arguments);
        };
    }

    // それ以外（TileSprite / DynamicTexture など）の保険
    const frameProto = P.Textures?.Frame?.prototype;
    if (frameProto && frameProto.setSize) {
        const origSetSize = frameProto.setSize;
        frameProto.setSize = function () {
            if (!this.data) { warnOnce('Frame'); return this; }
            return origSetSize.apply(this, arguments);
        };
    }

    // ピクセル判定（getPixel / getPixelAlpha）も、破棄済みフレームでは data が null になる
    const tmProto = P.Textures?.TextureManager?.prototype;
    ['getPixel', 'getPixelAlpha'].forEach((name) => {
        if (!tmProto || !tmProto[name]) return;
        const orig = tmProto[name];
        tmProto[name] = function (x, y, key, frame) {
            const f = this.getFrame(key, frame);
            if (f && !f.data) { warnOnce('Frame(' + name + ')'); return null; }
            return orig.apply(this, arguments);
        };
    });
}
