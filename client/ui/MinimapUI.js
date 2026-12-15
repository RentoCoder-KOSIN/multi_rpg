import { UI_LAYOUT } from './uiLayout.js';
import { getUILayout } from './UILayoutManager.js';
import { pinToScreen } from '../utils/screenFixed.js';
import { getSafeAreaInsets } from '../utils/safeArea.js';

/**
 * Minimap UI - 安定版レーダー形式ミニマップ（マスク不使用）
 */

// レイヤー名のキーワード → ミニマップ上の色。
// 「collision/wall/block」だけを見ていた以前の実装だと、マップによっては
// 該当レイヤーが存在せず地形が一切描画されないことがあったため、
// 主要なレイヤー名をひと通りカバーする。マッチしない場合は最後のdefaultを使う。
const TERRAIN_COLORS = [
    { keywords: ['wall', 'block', 'collision'], color: 0x555555 }, // 壁・障害物
    { keywords: ['water', 'lake', 'river'], color: 0x2288dd },     // 水場
    { keywords: ['lava'], color: 0xff3300 },                        // 溶岩
    { keywords: ['tree', 'forest'], color: 0x1f6b2f },              // 木々
    { keywords: ['grass'], color: 0x4caf50 },                       // 草地
    { keywords: ['sand', 'ash'], color: 0xc9a26a },                 // 砂・火山灰
    { keywords: ['stone', 'cave'], color: 0x6b6b6b },               // 岩・洞窟
    { keywords: ['floor'], color: 0xaaaaaa },                       // 屋内床
    { keywords: ['stairs'], color: 0xffffff },                      // 階段
    { keywords: ['shop'], color: 0x9b59b6 },                        // 店
    { keywords: ['quest'], color: 0xffd700 },                       // クエストボード等
    { keywords: ['town', 'city', 'road'], color: 0xbbbbbb },        // 街・道
    { keywords: ['teleport'], color: 0xffff00 },                    // テレポート床
    { keywords: ['ground', 'field', 'background'], color: 0x5a8f3c } // 汎用の地面
];
const DEFAULT_TERRAIN_COLOR = 0x336633;

function getTerrainColor(layerName) {
    const lname = (layerName || '').toLowerCase();
    for (const entry of TERRAIN_COLORS) {
        if (entry.keywords.some(k => lname.includes(k))) return entry.color;
    }
    return DEFAULT_TERRAIN_COLOR;
}

export default class MinimapUI {
    constructor(scene) {
        this.scene = scene;
        this.container = null;
        this.terrainGraphics = null; // 地形（滅多に変わらないのでキャッシュする）
        this.entityGraphics = null;  // 敵・仲間など、毎フレーム動くもの
        this.size = UI_LAYOUT.minimap.size.w;
        this.zoom = 0.15; // バランスの良い拡大率
        this.radius = this.size / 2;

        // 地形の再描画をプレイヤーがタイルをまたいだ時だけに絞るためのキャッシュ
        this._lastTerrainTileX = null;
        this._lastTerrainTileY = null;
        this._lastTerrainMapKey = null;
        this.mobileExpanded = false;

        this.createUI();
    }

    createUI() {
        // Position is managed by UILayoutManager (top-right corner)
        this.container = this.scene.add.container(0, 0);
        this.container.setScrollFactor(0);
        this.container.setDepth(5000); // 確実に最前面へ
        pinToScreen(this.container);
        getUILayout(this.scene).register('minimap', this.container);

        // 背景
        const bg = this.scene.add.graphics();
        bg.fillStyle(0x000000, 0.7);
        bg.fillCircle(this.radius, this.radius, this.radius);
        // 高級感のあるゴールド/グリーンの枠線
        bg.lineStyle(2, 0x00ff00, 1);
        bg.strokeCircle(this.radius, this.radius, this.radius);
        this.container.add(bg);

        // 描画部（地形とエンティティでレイヤーを分ける）
        this.terrainGraphics = this.scene.add.graphics();
        this.container.add(this.terrainGraphics);

        this.entityGraphics = this.scene.add.graphics();
        this.container.add(this.entityGraphics);

        // 方角テキスト
        const nText = this.scene.add.text(this.radius, 5, 'N', {
            fontSize: '10px',
            color: '#00ff00',
            fontFamily: 'Arial',
            fontWeight: 'bold'
        }).setOrigin(0.5);
        this.container.add(nText);

        if (this.scene.isMobile) {
            this.mapHitTarget = this.scene.add.circle(this.radius, this.radius, this.radius, 0xffffff, 0)
                .setInteractive(new Phaser.Geom.Circle(0, 0, this.radius), Phaser.Geom.Circle.Contains);
            this.mapHitTarget.on('pointerdown', (pointer, x, y, event) => {
                event?.stopPropagation();
                this.mobileExpanded = !this.mobileExpanded;
                this.applyMobileSize();
                this.scene.events.emit('mobile-minimap-toggle', this.mobileExpanded);
            });
            this.container.add(this.mapHitTarget);
            this.applyMobileSize();
            this.onMobileResize = () => this.applyMobileSize();
            this.scene.scale.on('resize', this.onMobileResize);
            this.scene.events.once('shutdown', () => this.scene.scale.off('resize', this.onMobileResize));
        }
    }

    applyMobileSize() {
        if (!this.scene.isMobile) return;
        const width = (this.scene.scale.gameSize || this.scene.scale).width;
        const safe = getSafeAreaInsets(this.scene);
        const availableWidth = width - safe.left - safe.right;
        const compactSize = Math.min(120, Math.max(82, availableWidth * 0.3));
        const displaySize = this.mobileExpanded ? Math.min(180, availableWidth - 24) : compactSize;
        getUILayout(this.scene).define('minimap', {
            anchor: 'top-right', margin: { x: 15 + safe.right, y: 15 + safe.top },
            size: { w: displaySize, h: displaySize }
        });
        this.scene.uiLayout.setSize('minimap', displaySize, displaySize);
        this.container.setScale(displaySize / this.size);
    }

    // 中心からの距離が円の中にあるかチェックするヘルパー
    isInside(x, y) {
        const dx = x - this.radius;
        const dy = y - this.radius;
        return (dx * dx + dy * dy) < (this.radius * this.radius);
    }

    // 地形は毎フレーム変化しないので、プレイヤーが今いるタイルが変わった時だけ
    // 再計算する（毎フレーム全レイヤー×範囲内タイルを舐めるとマップによっては重いため）。
    drawTerrain() {
        if (!this.scene.map) return;
        const player = this.scene.player;
        if (!player) return;

        const tileSize = 32;
        const range = 25;
        const px = Math.floor(player.x / tileSize);
        const py = Math.floor(player.y / tileSize);
        const mapKey = this.scene.currentMapKey || this.scene.map;

        if (px === this._lastTerrainTileX && py === this._lastTerrainTileY && mapKey === this._lastTerrainMapKey) {
            return; // タイルをまたいでいなければ再描画不要
        }
        this._lastTerrainTileX = px;
        this._lastTerrainTileY = py;
        this._lastTerrainMapKey = mapKey;

        this.terrainGraphics.clear();

        // 各レイヤーを走査（以前はcollision系のレイヤーしか描いておらず、
        // そのレイヤーが存在しないマップでは地形が何も見えなかった）
        this.scene.map.layers.forEach(layer => {
            const color = getTerrainColor(layer.name);
            this.terrainGraphics.fillStyle(color, 1);

            for (let ty = py - range; ty < py + range; ty++) {
                for (let tx = px - range; tx < px + range; tx++) {
                    const tile = this.scene.map.getTileAt(tx, ty, true, layer.name);
                    if (tile && tile.index !== -1 && tile.index !== 0) {
                        const rx = (tx * tileSize - player.x) * this.zoom + this.radius;
                        const ry = (ty * tileSize - player.y) * this.zoom + this.radius;

                        // 円の内側だけ描画（これがマスクの代わり）
                        if (this.isInside(rx, ry)) {
                            this.terrainGraphics.fillRect(rx, ry, tileSize * this.zoom, tileSize * this.zoom);
                        }
                    }
                }
            }
        });
    }

    drawEntities() {
        const player = this.scene.player;
        if (!player) return;

        const g = this.entityGraphics;
        g.clear();

        // 0. テレポートポータル (Cyan/Purple Diamond)
        if (this.scene.teleports) {
            this.scene.teleports.forEach(tp => {
                const cx = tp.x + (tp.width || 32) / 2;
                const cy = tp.y + (tp.height || 32) / 2;
                const rx = (cx - player.x) * this.zoom + this.radius;
                const ry = (cy - player.y) * this.zoom + this.radius;
                if (this.isInside(rx, ry)) {
                    const unlocked = tp.visual ? tp.visual.isUnlocked : tp.unlocked;
                    const color = unlocked ? 0x00ffff : 0xff33aa;
                    g.fillStyle(color, 1);
                    g.beginPath();
                    g.moveTo(rx, ry - 4);
                    g.lineTo(rx + 4, ry);
                    g.lineTo(rx, ry + 4);
                    g.lineTo(rx - 4, ry);
                    g.closePath();
                    g.fillPath();
                    g.lineStyle(1, 0xffffff, 0.9);
                    g.strokePath();
                }
            });
        }

        // 0.5 施設 (Facilities - Shop / Blacksmith / Board)
        if (this.scene.facilityZones) {
            this.scene.facilityZones.forEach(f => {
                const cx = f.zone.x + f.zone.width / 2;
                const cy = f.zone.y + f.zone.height / 2;
                const rx = (cx - player.x) * this.zoom + this.radius;
                const ry = (cy - player.y) * this.zoom + this.radius;
                if (this.isInside(rx, ry)) {
                    g.fillStyle(0xbb55ff, 1);
                    g.fillRect(rx - 2.5, ry - 2.5, 5, 5);
                    g.lineStyle(1, 0xffffff, 0.8);
                    g.strokeRect(rx - 2.5, ry - 2.5, 5, 5);
                }
            });
        }

        // 0.8 未開封の宝箱 (Gold Diamond)
        if (this.scene.chestObjects) {
            const opened = new Set(player.stats?.openedChests || []);
            const mapKey = this.scene.currentMapKey || this.scene.map?.key;
            this.scene.chestObjects.forEach(chest => {
                const chestKey = `${mapKey}:${chest.id}`;
                if (!opened.has(chestKey) && !chest.isOpened) {
                    const rx = (chest.x - player.x) * this.zoom + this.radius;
                    const ry = (chest.y - player.y) * this.zoom + this.radius;
                    if (this.isInside(rx, ry)) {
                        g.fillStyle(0xffd700, 1);
                        g.fillCircle(rx, ry, 2.5);
                        g.lineStyle(1, 0xffaa00, 0.8);
                        g.strokeCircle(rx, ry, 2.5);
                    }
                }
            });
        }

        // 1. NPC (Yellow)
        g.fillStyle(0xffff00, 1);
        if (this.scene.npcs) {
            this.scene.npcs.forEach(npc => {
                if (npc.active) this.drawDot(npc.x, npc.y, player, 2);
            });
        }

        // 2. 他のプレイヤー (Blue)
        const partyIds = new Set(
            (this.scene.networkManager?.partyData?.members || []).map(m => m.id)
        );
        g.fillStyle(0x00ccff, 1);
        if (this.scene.networkManager) {
            const others = this.scene.networkManager.getOtherPlayers();
            Object.entries(others).forEach(([id, p]) => {
                if (p.active && !partyIds.has(id)) this.drawDot(p.x, p.y, player, 2);
            });
        }

        // 3. 敵 (Red / Boss: Gold ring pulse)
        if (this.scene.networkManager) {
            const enemies = this.scene.networkManager.getEnemies();
            Object.values(enemies).forEach(e => {
                if (!e.active) return;
                const isBoss = (e.type && e.type.includes('boss')) || (this.scene.boss === e);
                const rx = (e.x - player.x) * this.zoom + this.radius;
                const ry = (e.y - player.y) * this.zoom + this.radius;
                if (this.isInside(rx, ry)) {
                    if (isBoss) {
                        g.fillStyle(0xff0044, 1);
                        g.fillCircle(rx, ry, 4.5);
                        g.lineStyle(1.5, 0xffff00, 0.9);
                        g.strokeCircle(rx, ry, 4.5);
                    } else {
                        g.fillStyle(0xff3300, 1);
                        g.fillCircle(rx, ry, 2);
                    }
                }
            });
        }
        if (this.scene.boss && this.scene.boss.active) {
            const rx = (this.scene.boss.x - player.x) * this.zoom + this.radius;
            const ry = (this.scene.boss.y - player.y) * this.zoom + this.radius;
            if (this.isInside(rx, ry)) {
                g.fillStyle(0xff0044, 1);
                g.fillCircle(rx, ry, 5);
                g.lineStyle(1.5, 0xffff00, 1);
                g.strokeCircle(rx, ry, 5);
            }
        }

        // 3.5 パーティーメンバー (Orange + white ring)
        if (this.scene.networkManager && partyIds.size > 1) {
            const others = this.scene.networkManager.getOtherPlayers();
            const rim = this.radius - 5;
            partyIds.forEach(id => {
                const p = others[id];
                if (!p || !p.active) return;
                let dx = (p.x - player.x) * this.zoom;
                let dy = (p.y - player.y) * this.zoom;
                const len = Math.hypot(dx, dy);
                if (len > rim) { dx = dx / len * rim; dy = dy / len * rim; }
                g.fillStyle(0xffa500, 1);
                g.fillCircle(this.radius + dx, this.radius + dy, 3.5);
                g.lineStyle(1.5, 0xffffff, 1);
                g.strokeCircle(this.radius + dx, this.radius + dy, 3.5);
            });
        }

        // 4. 自分 (Center Green) & 向きインジケータ
        g.fillStyle(0x00ff00, 1);
        g.fillCircle(this.radius, this.radius, 4);

        // 向き（移動中なら速度ベクトル、静止時は facingDirection）
        const vx = player.body?.velocity?.x || 0;
        const vy = player.body?.velocity?.y || 0;
        let angle = 0;
        if (Math.hypot(vx, vy) > 5) {
            angle = Math.atan2(vy, vx);
        } else {
            angle = (player.facingDirection === -1) ? Math.PI : 0;
        }

        const arrowDist = 11;
        const tipX = this.radius + Math.cos(angle) * arrowDist;
        const tipY = this.radius + Math.sin(angle) * arrowDist;
        const leftX = this.radius + Math.cos(angle + 2.5) * 6;
        const leftY = this.radius + Math.sin(angle + 2.5) * 6;
        const rightX = this.radius + Math.cos(angle - 2.5) * 6;
        const rightY = this.radius + Math.sin(angle - 2.5) * 6;

        g.fillStyle(0x00ff88, 1);
        g.beginPath();
        g.moveTo(tipX, tipY);
        g.lineTo(leftX, leftY);
        g.lineTo(this.radius, this.radius);
        g.lineTo(rightX, rightY);
        g.closePath();
        g.fillPath();
    }

    drawDot(worldX, worldY, player, dotSize) {
        const rx = (worldX - player.x) * this.zoom + this.radius;
        const ry = (worldY - player.y) * this.zoom + this.radius;

        if (this.isInside(rx, ry)) {
            this.entityGraphics.fillCircle(rx, ry, dotSize);
        }
    }

    update() {
        if (!this.entityGraphics || !this.scene.player) return;
        this.drawTerrain();

        const now = this.scene?.time?.now || Date.now();
        // 低スペックPC負荷軽減: ミニマップのエンティティ再描画を50ms間隔(秒20回)に抑制
        if (this._lastEntityDrawTime && now - this._lastEntityDrawTime < 50) return;
        this._lastEntityDrawTime = now;

        this.drawEntities();
    }

    destroy() {
        if (this.container) this.container.destroy();
    }
}
