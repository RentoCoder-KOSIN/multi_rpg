let probe;

/** Read iOS/Android display cutouts and return their in-game pixel equivalents. */
export function getSafeAreaInsets(scene) {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
        return { top: 0, right: 0, bottom: 0, left: 0 };
    }
    if (!probe) {
        probe = document.createElement('div');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = [
            'position:fixed', 'visibility:hidden', 'pointer-events:none',
            'padding-top:env(safe-area-inset-top)', 'padding-right:env(safe-area-inset-right)',
            'padding-bottom:env(safe-area-inset-bottom)', 'padding-left:env(safe-area-inset-left)'
        ].join(';');
        document.body.appendChild(probe);
    }
    const style = getComputedStyle(probe);
    const gameHeight = (scene?.scale?.gameSize || scene?.scale)?.height || 640;
    // Safe-area values are CSS pixels. Convert them using the actual canvas
    // display scale, rather than window.innerHeight: in landscape mobile
    // browsers the visual viewport and the game root can have different sizes.
    const canvasHeight = scene?.game?.canvas?.getBoundingClientRect?.().height
        || document.getElementById('game-root')?.getBoundingClientRect?.().height
        || window.innerHeight;
    const factor = Math.max(0.1, canvasHeight / gameHeight);
    return {
        top: parseFloat(style.paddingTop) / factor || 0,
        right: parseFloat(style.paddingRight) / factor || 0,
        bottom: parseFloat(style.paddingBottom) / factor || 0,
        left: parseFloat(style.paddingLeft) / factor || 0
    };
}
