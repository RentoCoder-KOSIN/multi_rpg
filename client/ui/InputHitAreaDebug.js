import { UI_FONT } from '../fontConfig.js';

/** Add a scene-wide toggle for live outlines around every interactive hit area. */
export function setupInputHitAreaDebug(scene) {
    const buttonWidth = 150;
    const buttonHeight = 30;
    const button = scene.add.container(scene.scale.width - buttonWidth / 2 - 12, 22)
        .setScrollFactor(0).setDepth(200000);
    const bg = scene.add.rectangle(0, 0, buttonWidth, buttonHeight, 0x26364a, 0.96)
        .setStrokeStyle(1, 0x7890a8, 1);
    const label = scene.add.text(0, 0, '当たり判定 OFF', {
        fontSize: '12px', fontFamily: UI_FONT, color: '#ffffff'
    }).setOrigin(0.5);
    button.add([bg, label]);
    button.setSize(buttonWidth, buttonHeight).setInteractive(
        new Phaser.Geom.Rectangle(-buttonWidth / 2, -buttonHeight / 2, buttonWidth, buttonHeight),
        Phaser.Geom.Rectangle.Contains
    );
    button.input.cursor = 'pointer';

    let enabled = false;
    const debuggedObjects = new Map();
    const visit = (object, parentVisible = true) => {
        if (!object?.active) return;
        const visible = parentVisible && object.visible !== false;
        if (object.input?.enabled) {
            if (!debuggedObjects.has(object)) {
                try {
                    scene.input.enableDebug(object, 0xff35d3);
                    debuggedObjects.set(object, object.input.hitAreaDebug);
                } catch {
                    // Phaser draws debug outlines for its built-in geometry hit areas.
                }
            }
            object.input.hitAreaDebug?.setVisible(visible);
        }
        if (Array.isArray(object.list)) object.list.forEach(child => visit(child, visible));
    };
    const scan = () => {
        if (!enabled) return;
        debuggedObjects.forEach((debugShape, object) => {
            if (!object?.active || !object.input?.enabled) {
                if (object?.input) scene.input.removeDebug(object);
                else debugShape?.destroy();
                debuggedObjects.delete(object);
            }
        });
        scene.children.list.forEach(visit);
    };
    const toggle = (pointer, x, y, event) => {
        event?.stopPropagation();
        enabled = !enabled;
        label.setText(`当たり判定 ${enabled ? 'ON' : 'OFF'}`);
        label.setColor(enabled ? '#ff9bea' : '#ffffff');
        bg.setFillStyle(enabled ? 0x51204b : 0x26364a, 0.96);
        if (enabled) {
            scan();
        } else {
            removeDebugShapes();
        }
    };
    const removeDebugShapes = () => {
        debuggedObjects.forEach((debugShape, object) => {
            if (object?.input) scene.input.removeDebug(object);
            else debugShape?.destroy();
        });
        debuggedObjects.clear();
    };

    button.on('pointerdown', toggle);
    scene.events.on('postupdate', scan);
    const reposition = gameSize => button.setPosition(gameSize.width - buttonWidth / 2 - 12, 22);
    scene.scale.on('resize', reposition);
    scene.events.once('shutdown', () => {
        scene.events.off('postupdate', scan);
        scene.scale.off('resize', reposition);
        removeDebugShapes();
    });
    return button;
}
