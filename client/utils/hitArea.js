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

/**
 * スクロール一覧内の要素用の矩形判定。
 * マスクは描画を隠すだけで入力は遮らないため、表示範囲の外では反応させない。
 * @param {Function} getViewport 画面座標の表示範囲(Phaser.Geom.Rectangle)を返す関数
 */
export function setClippedHitArea(target, getViewport) {
    const area = new Phaser.Geom.Rectangle(0, 0, target.width, target.height);
    const screenPoint = new Phaser.Math.Vector2();
    target.setInteractive(area, (shape, x, y, gameObject) => {
        if (!Phaser.Geom.Rectangle.Contains(shape, x, y)) return false;
        gameObject.getWorldTransformMatrix().transformPoint(
            x - gameObject.displayOriginX, y - gameObject.displayOriginY, screenPoint);
        return getViewport().contains(screenPoint.x, screenPoint.y);
    });
    target.input.cursor = 'pointer';
    return target;
}
