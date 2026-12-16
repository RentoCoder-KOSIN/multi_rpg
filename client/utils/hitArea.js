/**
 * 円形の当たり判定を、見た目の中心に合わせて設定する。
 * Phaserは判定前にポインタ座標へ displayOrigin（通常は幅・高さの半分）を加えるため、
 * 判定図形はオブジェクトの中心(0,0)ではなく左上を原点として指定する必要がある。
 * Containerの場合は、先に setSize() を呼んでおくこと。
 */
export function setCircleHitArea(gameObject, radius) {
    const circle = new Phaser.Geom.Circle(gameObject.displayOriginX, gameObject.displayOriginY, radius);
    return gameObject.setInteractive(circle, Phaser.Geom.Circle.Contains);
}
