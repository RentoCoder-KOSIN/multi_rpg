// animations/playerAnimations.js
export function createPlayerAnimations(scene) {
    // The supplied 9-frame character sheet has authored left, front, and right poses.
    // Use those poses for standstill instead of snapping every player to the front frame.
    if (!scene.anims.exists('idle-left')) {
        scene.anims.create({ key: 'idle-left', frames: [{ key: 'dude', frame: 0 }], frameRate: 1, repeat: 0 });
    }
    if (!scene.anims.exists('idle-right')) {
        scene.anims.create({ key: 'idle-right', frames: [{ key: 'dude', frame: 5 }], frameRate: 1, repeat: 0 });
    }

    if (!scene.anims.exists('walk-left')) {
        scene.anims.create({
            key: 'walk-left',
            frames: scene.anims.generateFrameNumbers('dude', { start: 0, end: 3 }),
            frameRate: 10,
            repeat: -1
        });
    }

    if (!scene.anims.exists('walk-right')) {
        scene.anims.create({
            key: 'walk-right',
            frames: scene.anims.generateFrameNumbers('dude', { start: 5, end: 8 }),
            frameRate: 10,
            repeat: -1
        });
    }

    if (!scene.anims.exists('idle')) {
        scene.anims.create({
            key: 'idle',
            frames: [{ key: 'dude', frame: 4 }],
            frameRate: 10
        });
    }
}
