import { UI_FONT } from '../fontConfig.js';
import { SKILLS } from "../data/skills.js";
import { JOBS } from "../data/jobs.js";
import { UNIQUE_SKILLS } from "../data/skills/uniqueSkills.js";
import BaseWindowUI from "./BaseWindowUI.js";
import JobSkillPreviewUI from "./JobSkillPreviewUI.js";
import { TOTAL_SKILL_SLOTS } from "../gameConstants.js";
import { ELEMENT_INFO } from "../data/elements.js";
import { ITEMS } from "../data/items.js";
import { setClippedHitArea } from '../utils/hitArea.js';

const DIGIT_CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8'].slice(0, TOTAL_SKILL_SLOTS);

export default class SkillManagerUI extends BaseWindowUI {
    constructor(scene) {
        super(scene, {
            title: '🔮 SKILL MANAGER',
            width: 700,
            height: 500,
            fullScreen: true,
            depth: 120000,
            themeColor: 0x4a90e2,
            overlayAlpha: 0.7
        });

        this.listItems = [];
        this.selectedIndex = 0;
        this._mobileSkillSelection = null;
    }

    createUI() {
        if (this.container) return;
        this.createWindow();

        const panelWidth = this.config.width;
        const panelHeight = this.config.height;

        // Job Exp Display
        this.jobExpText = this.scene.add.text(-panelWidth / 2 + 40, -panelHeight / 2 + 72, '', {
            fontSize: '14px', fontFamily: UI_FONT, color: '#ffd700'
        });
        this.container.add(this.jobExpText);

        // Active Skills Display (Current Setup)
        this.activeSkillsContainer = this.scene.add.container(0, -panelHeight / 2 + 125);
        this.container.add(this.activeSkillsContainer);
        this.refreshActiveSkillsDisplay();

        // Scrollable List Area
        this.listContainer = this.scene.add.container(0, 0);
        const maskShape = this.scene.add.graphics();
        maskShape.setScrollFactor(0);
        this.listMaskShape = maskShape;
        this.updateListViewport();
        const mask = maskShape.createGeometryMask();
        maskShape.setVisible(false);
        this.listContainer.setMask(mask);
        this.container.add(this.listContainer);
        this._onSkillResize = () => this.updateListViewport();
        this.scene.scale.on('resize', this._onSkillResize);
        this.scene.events.once('shutdown', () => this.scene.scale.off('resize', this._onSkillResize));

        // Guidance Text
        this.guidanceText = this.scene.add.text(0, panelHeight / 2 - 30, `Arrows/Wheel: 移動 | Enter: 習得/転職 | 1-${TOTAL_SKILL_SLOTS}: セット | L: 強化 | V: スキル詳細`, {
            fontSize: '12px', fontFamily: UI_FONT, color: '#ffffff', align: 'center', stroke: '#000', strokeThickness: 2
        }).setOrigin(0.5);
        this.container.add(this.guidanceText);
        this.createSkillDetailModal();

        // Input Handling (Number keys, Arrow keys, Wheel, V key)
        this.keyHandler = (event) => {
            if (!this.isOpen) return;
            if (this.scene.confirmDialog?.isBlocking()) return;
            if (event.code === 'ArrowDown') {
                this.selectedIndex = Math.min(this.listItems.length - 1, this.selectedIndex + 1);
                this.updateSelection();
            } else if (event.code === 'ArrowUp') {
                this.selectedIndex = Math.max(0, this.selectedIndex - 1);
                this.updateSelection();
            } else if (event.code === 'Enter') {
                this.handleAction();
            } else if (DIGIT_CODES.includes(event.code)) {
                const slot = parseInt(event.key) - 1;
                this.handleSetSlot(slot);
            } else if (event.code === 'KeyL') {
                const item = this.listItems[this.selectedIndex];
                if (item && item.isUnlocked) {
                    this.confirmLevelUp(item.skillId);
                }
            } else if (event.code === 'KeyV') {
                const item = this.listItems[this.selectedIndex];
                if (item?.isPromotion) {
                    this.openJobSkillPreview(item.nextJobId);
                }
            }
        };
        this.scene.input.keyboard.on('keydown', this.keyHandler);

        this.wheelHandler = (pointer, gameObjects, deltaX, deltaY) => {
            if (!this.isOpen || this.scene.confirmDialog?.isBlocking()) return;
            if (deltaY > 0) {
                this.selectedIndex = Math.min(this.listItems.length - 1, this.selectedIndex + 1);
                this.updateSelection();
            } else if (deltaY < 0) {
                this.selectedIndex = Math.max(0, this.selectedIndex - 1);
                this.updateSelection();
            }
        };
        this.scene.input.on('wheel', this.wheelHandler);

        // Touch scrolling for the clipped skill list. Dragging does not activate a row.
        this._skillTouchDown = pointer => {
            if (!this.isOpen || !this.scene.isMobile || !pointer.wasTouch) return;
            this._pendingSkillTapIndex = null;
            const { width, height } = this.scene.scale;
            const top = height / 2 - 80;
            const bottom = height - 65;
            if (pointer.x < 12 || pointer.x > width - 12 || pointer.y < top || pointer.y > bottom) return;
            this._skillTouchDrag = { id: pointer.id, startY: pointer.y, startListY: this.listContainer.y, moved: false };
        };
        this._skillTouchMove = pointer => {
            const drag = this._skillTouchDrag;
            if (!drag || drag.id !== pointer.id || !pointer.isDown) return;
            const delta = pointer.y - drag.startY;
            if (Math.abs(delta) > 6) drag.moved = true;
            if (!drag.moved) return;
            const scale = this.listContainer.scaleY || 1;
            const minY = -Math.max(0, this.listItems.length * 70 * scale - (this.scene.scale.height / 2 - 145));
            const fixedStep = 70 * scale;
            this.listContainer.y = Phaser.Math.Clamp(drag.startListY + (delta < 0 ? -fixedStep : fixedStep), minY, 0);
        };
        this._skillTouchUp = pointer => {
            const drag = this._skillTouchDrag;
            if (!drag || drag.id !== pointer.id) return;
            this._skillTouchDrag = null;
            if (drag.moved) {
                this._skipSkillTapUntil = Date.now() + 120;
                this._pendingSkillTapIndex = null;
                return;
            }
            const index = this._pendingSkillTapIndex;
            this._pendingSkillTapIndex = null;
            if (Number.isInteger(index)) {
                this.selectedIndex = index;
                this._mobileSkillSelection = this.listItems[index]?.isUnlocked ? index : null;
                this.updateSelection();
                if (this.listItems[index]?.isUnlocked) {
                    this.scene.notificationUI?.show('上のスロットをタップしてセット', 'info');
                } else {
                    this.handleAction();
                }
            }
        };
        this.scene.input.on('pointerdown', this._skillTouchDown);
        this.scene.input.on('pointermove', this._skillTouchMove);
        this.scene.input.on('pointerup', this._skillTouchUp);
        this.scene.input.on('pointerupoutside', this._skillTouchUp);
    }

    updateListViewport() {
        if (!this.listMaskShape || !this.config) return;
        const { width, height } = this.scene.scale;
        const panelWidth = this.config.width;
        const panelHeight = this.config.height;
        this.listMaskShape.clear();
        this.listMaskShape.fillStyle(0xffffff);
        const top = height / 2 - 80;
        const bottom = height - 65;
        this.listViewport = new Phaser.Geom.Rectangle(width / 2 - panelWidth / 2 + 20, top,
            Math.max(0, panelWidth - 40), Math.max(0, bottom - top));
        this.listMaskShape.fillRectShape(this.listViewport);
        if (this.activeSkillsContainer) this.activeSkillsContainer.setY(-panelHeight / 2 + 125);
        if (this.activeSkillsContainer) {
            const slotScale = this.scene.isMobile ? Math.min(1, (width - 24) / (TOTAL_SKILL_SLOTS * 76)) : 1;
            this.activeSkillsContainer.setScale(slotScale);
        }
        if (this.listContainer) {
            const listScale = this.scene.isMobile ? Math.min(1, (width - 24) / 620) : 1;
            this.listContainer.setScale(listScale);
        }
        if (this.guidanceText) this.guidanceText.setY(panelHeight / 2 - 30);
    }

    open() {
        if (!this.container) this.createUI();
        super.open();
        this.selectedIndex = 0;
        this.refreshList();
    }

    refreshActiveSkillsDisplay() {
        if (!this.activeSkillsContainer) return;
        this.activeSkillsContainer.removeAll(true);
        const player = this.scene.player;
        if (!player) return;

        const activeSkills = player.stats.activeSkills;

        // 8枠を1行で表示（2行にすると下のスキル一覧と重なって見づらいため）
        const columns = TOTAL_SKILL_SLOTS;
        const spacingX = 76;
        const spacingY = 0;
        const startX = -((columns - 1) * spacingX) / 2;

        for (let i = 0; i < TOTAL_SKILL_SLOTS; i++) {
            const col = i % columns;
            const row = Math.floor(i / columns);
            const x = startX + (col * spacingX);
            const y = row * spacingY;
            const skillId = activeSkills[i];
            const quickItemId = typeof skillId === 'string' && skillId.startsWith('item:') ? skillId.slice(5) : null;
            const quickItem = quickItemId ? ITEMS[quickItemId] : null;
            const skillDef = quickItem ? null : SKILLS[skillId];

            const bg = this.scene.add.rectangle(x, y, 62, 62, 0x222233).setStrokeStyle(2, 0x4a90e2);
            const label = this.scene.add.text(x - 26, y - 26, `${i + 1}`, { fontSize: '11px', color: '#888888' });

            this.activeSkillsContainer.add([bg, label]);

            if (this.scene.isMobile) {
                const slotHitSize = 68;
                const slotHit = this.scene.add.rectangle(x, y, slotHitSize, slotHitSize, 0xffffff, 0)
                    .setInteractive();
                slotHit.input.cursor = 'pointer';
                slotHit.on('pointerdown', (pointer, lx, ly, event) => {
                    event?.stopPropagation();
                    const item = this.listItems[this.selectedIndex];
                    if (!item?.isUnlocked || this._mobileSkillSelection !== this.selectedIndex) {
                        this.scene.notificationUI?.show('先にセットするスキルを選んでください', 'info');
                        return;
                    }
                    this.handleSetSlot(i);
                    this._mobileSkillSelection = null;
                });
                this.activeSkillsContainer.add(slotHit);
            }

            if (quickItem) {
                const icon = this.scene.add.text(x, y - 6, quickItem.stats?.healMp ? '🔷' : '🧪', { fontSize: '24px' }).setOrigin(0.5);
                const name = this.scene.add.text(x, y + 20, quickItem.name, {
                    fontSize: '9px', color: '#8dffb3', align: 'center', wordWrap: { width: 68 }, maxLines: 1
                }).setOrigin(0.5);
                this.activeSkillsContainer.add([icon, name]);
            } else if (skillDef) {
                const icon = this.scene.add.text(x, y - 6, skillDef.icon, { fontSize: '24px' }).setOrigin(0.5);
                const name = this.scene.add.text(x, y + 20, skillDef.name, {
                    fontSize: '9px', color: '#ffffff', align: 'center', wordWrap: { width: 68 }, maxLines: 1
                }).setOrigin(0.5);
                this.activeSkillsContainer.add([icon, name]);
            } else {
                const empty = this.scene.add.text(x, y, 'Empty', { fontSize: '11px', color: '#444455' }).setOrigin(0.5);
                this.activeSkillsContainer.add(empty);
            }
        }
    }

    createSkillDetailModal() {
        this.skillDetailModal = this.scene.add.container(0, 0).setVisible(false);
        const overlay = this.scene.add.rectangle(0, 0, this.config.width, this.config.height, 0x050812, 0.82)
            .setInteractive();
        overlay.on('pointerdown', (pointer, x, y, event) => event?.stopPropagation());

        const panel = this.scene.add.graphics();
        panel.fillStyle(0x111a2d, 1);
        panel.fillRoundedRect(-270, -150, 540, 300, 14);
        panel.lineStyle(2, 0x73b7ff, 1);
        panel.strokeRoundedRect(-270, -150, 540, 300, 14);

        this.skillDetailTitle = this.scene.add.text(-238, -116, '', {
            fontSize: '18px', fontFamily: UI_FONT, color: '#ffe07a',
            wordWrap: { width: 420 }, maxLines: 2
        });
        this.skillDetailMeta = this.scene.add.text(-238, -62, '', {
            fontSize: '12px', fontFamily: UI_FONT, color: '#8fc1ff',
            wordWrap: { width: 470 }, maxLines: 2
        });
        this.skillDetailDescription = this.scene.add.text(-238, -18, '', {
            fontSize: '14px', fontFamily: UI_FONT, color: '#f1f5f9',
            wordWrap: { width: 470, useAdvancedWrap: true }, lineSpacing: 5, maxLines: 5
        });
        const closeBg = this.scene.add.rectangle(0, 112, 130, 34, 0x285b91, 1)
            .setStrokeStyle(1, 0xa9d4ff, 1)
            .setInteractive();
        closeBg.input.cursor = 'pointer';
        const closeText = this.scene.add.text(0, 112, '閉じる', {
            fontSize: '13px', fontFamily: UI_FONT, color: '#ffffff'
        }).setOrigin(0.5);
        closeBg.on('pointerdown', (pointer, x, y, event) => {
            event?.stopPropagation();
            this.skillDetailModal.setVisible(false);
        });
        this.skillDetailModal.add([overlay, panel, this.skillDetailTitle, this.skillDetailMeta,
            this.skillDetailDescription, closeBg, closeText]);
        this.container.add(this.skillDetailModal);
    }

    showSkillDetails(skillId, skillDef) {
        const element = skillDef.element ? ELEMENT_INFO[skillDef.element] : null;
        const target = skillDef.targetType === 'enemy' ? '敵対象' :
            skillDef.targetType === 'ally' ? '味方対象' : skillDef.targetType === 'self' ? '自身対象' : '';
        const range = skillDef.range ? `射程 ${skillDef.range}` : '';
        const cost = `MP ${skillDef.mpCost || 0}`;
        const tags = [cost, target, range, element ? `${element.icon}${element.name}属性` : '', skillDef.type === 'passive' ? 'パッシブ' : '']
            .filter(Boolean).join('　｜　');
        this.skillDetailTitle.setText(`${skillDef.icon || '✨'} ${skillDef.name || skillId}`);
        this.skillDetailMeta.setText(tags);
        const skillLevel = this.scene.player?.stats?.skillLevels?.[skillId] || 0;
        const passiveDetails = skillDef.type === 'passive'
            ? this.getPassiveEffectText(skillDef, skillLevel)
            : '';
        this.skillDetailDescription.setText([skillDef.description || '説明はありません。', passiveDetails].filter(Boolean).join('\n\n'));
        this.skillDetailModal.setVisible(true);
        this.container.bringToTop(this.skillDetailModal);
    }

    refreshList() {
        this.listContainer.removeAll(true);
        this.listItems = [];

        const player = this.scene.player;
        if (!player) return;

        const currentJob = player.stats.job;
        const jobDef = JOBS[currentJob];
        const currentLevel = player.stats.level;
        const unlockedSkills = player.stats.unlockedSkills;

        // 職業の系譜を遡る（ファイター -> ナイト、など）
        let lineage = [currentJob];
        let checkJobId = currentJob;
        while (true) {
            let parent = Object.values(JOBS).find(j => (j.nextJobs || []).includes(checkJobId));
            if (parent) {
                lineage.push(parent.id);
                checkJobId = parent.id;
            } else {
                break;
            }
        }

        let allSkills = [];

        // 上位職への転職チェック (現在の職業のみ)。基本職からは複数の上位職（nextJobs）から選べる
        if (jobDef && jobDef.nextJobs) {
            jobDef.nextJobs.forEach(nextJobId => {
                const nextJobDef = JOBS[nextJobId];
                if (nextJobDef) {
                    allSkills.push({
                        isPromotion: true,
                        nextJobId,
                        reqLevel: nextJobDef.reqLevel || 50,
                        jobDef: nextJobDef
                    });
                }
            });
        }

        // 全職業系譜のスキルを集約
        lineage.forEach(jId => {
            const j = JOBS[jId];
            if (j && j.skills) {
                Object.entries(j.skills).forEach(([lvl, skills]) => {
                    const levelReq = parseInt(lvl);
                    skills.forEach(skillId => {
                        const existing = allSkills.find(s => s.id === skillId);
                        if (!existing) {
                            allSkills.push({ isPromotion: false, id: skillId, reqLevel: levelReq, isLineage: true });
                        } else if (!existing.isPromotion) {
                            if (levelReq < existing.reqLevel) existing.reqLevel = levelReq;
                            existing.isLineage = true;
                        }
                    });
                });
            }
        });

        // 習得済みスキルをチェック
        unlockedSkills.forEach(skillId => {
            const existing = allSkills.find(s => s.id === skillId);
            if (!existing) {
                // 系譜外だが既に習得しているスキル（過去の職業の遺産など）
                allSkills.push({ isPromotion: false, id: skillId, reqLevel: 0, isLineage: false });
            }
        });

        // 所持中の回復アイテムも、スキルと同じ1〜8枠へ登録できる。
        const quickItems = [...new Set((player.stats.inventory || [])
            .map(entry => typeof entry === 'string' ? entry : entry.id)
            .filter(id => {
                const item = ITEMS[id];
                return item?.type === 'consumable' && ((item.stats?.heal || item.stats?.healMp || item.stats?.healPct || item.stats?.healMpPct));
            }))];
        quickItems.forEach(itemId => allSkills.push({ isQuickItem: true, itemId }));

        // ソート（転職情報を上、それ以外を必要レベル順。系譜外は基本下に）
        allSkills.sort((a, b) => {
            if (a.isPromotion && b.isPromotion) return 0; // 上位職候補どうしは定義順のまま
            if (a.isPromotion) return -1;
            if (b.isPromotion) return 1;
            // 両方スキルなら、まず系譜かどうかで並べる
            if (a.isLineage !== b.isLineage) return b.isLineage ? 1 : -1;
            return a.reqLevel - b.reqLevel;
        });

        const startY = -50; // 一覧の先頭アイテムの中心（枠の下、ガイド文の上に収まる）
        const itemHeight = 70;

        allSkills.forEach((skillInfo, index) => {
            const y = startY + (index * itemHeight);
            const container = this.scene.add.container(0, y);

            // Background
            const bg = this.scene.add.graphics();
            this.drawListItem(bg, 600, 60, 0x1a1a2e, 0.8, 0x444455, 0.5);
            container.add(bg);

            if (skillInfo.isPromotion) {
                // 転職アイテムの特別表示
                const nextJob = skillInfo.jobDef;
                bg.clear();
                this.drawListItem(bg, 600, 60, 0x4b0082, 0.4, 0xffd700, 1);

                const icon = this.scene.add.text(-270, 0, '⭐', { fontSize: '28px' }).setOrigin(0.5);
                const name = this.scene.add.text(-225, -15, `上位職：${nextJob.name}`, {
                    fontSize: '15px', fontFamily: UI_FONT, color: '#ffd700', style: 'bold'
                });

                // 習得スキル名のプレビュー一覧
                const jobSkillNames = [];
                if (nextJob.skills) {
                    Object.values(nextJob.skills).flat().forEach(sid => {
                        const s = SKILLS[sid];
                        if (s) jobSkillNames.push(`${s.icon || ''}${s.name}`);
                    });
                }
                const skillPreviewStr = jobSkillNames.length > 0 ? `習得: ${jobSkillNames.join(' / ')}` : nextJob.description;

                const skillPreviewText = this.scene.add.text(-225, 0, skillPreviewStr, {
                    fontSize: '10px', fontFamily: UI_FONT, color: '#aaccff', wordWrap: { width: 330 },
                    lineSpacing: 1
                });
                const desc = this.scene.add.text(-225, 22, nextJob.description, {
                    fontSize: '9px', color: '#aaaaaa', wordWrap: { width: 330 },
                    maxLines: 2, lineSpacing: 1
                });
                container.add([icon, name, skillPreviewText, desc]);

                // 🔍 スキル詳細ボタン
                const detailBtn = this.scene.add.graphics();
                detailBtn.fillStyle(0x1a3a60, 1);
                detailBtn.fillRoundedRect(120, -14, 90, 28, 6);
                detailBtn.lineStyle(1.5, 0x4a90e2, 1);
                detailBtn.strokeRoundedRect(120, -14, 90, 28, 6);

                const detailTxt = this.scene.add.text(165, 0, '🔍 詳細 [V]', {
                    fontSize: '11px', fontFamily: UI_FONT, color: '#ffffff'
                }).setOrigin(0.5);

                const detailHit = this.scene.add.rectangle(165, 0, 90, 28, 0x000000, 0);
                setClippedHitArea(detailHit, () => this.listViewport);
                detailHit.on('pointerover', () => {
                    detailBtn.clear();
                    detailBtn.fillStyle(0x2a5a90, 1);
                    detailBtn.fillRoundedRect(120, -14, 90, 28, 6);
                    detailBtn.lineStyle(1.5, 0x66ccff, 1);
                    detailBtn.strokeRoundedRect(120, -14, 90, 28, 6);
                });
                detailHit.on('pointerout', () => {
                    detailBtn.clear();
                    detailBtn.fillStyle(0x1a3a60, 1);
                    detailBtn.fillRoundedRect(120, -14, 90, 28, 6);
                    detailBtn.lineStyle(1.5, 0x4a90e2, 1);
                    detailBtn.strokeRoundedRect(120, -14, 90, 28, 6);
                });
                detailHit.on('pointerdown', (p, x, y, event) => {
                    if (event) event.stopPropagation();
                    this.openJobSkillPreview(skillInfo.nextJobId);
                });
                container.add([detailBtn, detailTxt, detailHit]);

                const canPromote = player.stats.level >= skillInfo.reqLevel;
                // Keep the status in its own compact column so it cannot collide with the preview button.
                const statusStr = canPromote ? '転職可能' : `Lv.${skillInfo.reqLevel}必要`;
                const statusColor = canPromote ? '#00ff00' : '#ff5555';
                const statusText = this.scene.add.text(285, 0, statusStr, {
                    fontSize: '10px', fontFamily: UI_FONT, color: statusColor, style: 'bold'
                }).setOrigin(1, 0.5);
                container.add(statusText);

                this.listItems.push({ isPromotion: true, nextJobId: skillInfo.nextJobId, canPromote, bg, container });
            } else if (skillInfo.isQuickItem) {
                const quickItem = ITEMS[skillInfo.itemId];
                const count = (player.stats.inventory || []).reduce((n, e) => n + ((typeof e === 'string' ? e : e.id) === quickItem.id ? (typeof e === 'string' ? 1 : e.count || 1) : 0), 0);
                const icon = this.scene.add.text(-270, 0, quickItem.stats?.healMp ? '🔷' : '🧪', { fontSize: '26px' }).setOrigin(0.5);
                const name = this.scene.add.text(-220, -10, `クイック: ${quickItem.name} x${count}`, {
                    fontSize: '14px', fontFamily: UI_FONT, color: '#8dffb3'
                });
                const desc = this.scene.add.text(-220, 15, `${quickItem.description} 数字キーでスロットにセット`, { fontSize: '11px', color: '#aaaaaa' });
                container.add([icon, name, desc]);
                this.listItems.push({ isQuickItem: true, itemId: quickItem.id, isUnlocked: true, bg, container });
            } else {
                const skillDef = SKILLS[skillInfo.id];
                if (!skillDef) return;

                const isUnlocked = unlockedSkills.includes(skillInfo.id);
                const reqMet = currentLevel >= skillInfo.reqLevel;
                const canUnlock = !isUnlocked && reqMet;
                const cost = skillDef.unlockCost || 0;

                // Icon
                const icon = this.scene.add.text(-270, 0, skillDef.icon, { fontSize: '28px' }).setOrigin(0.5);
                container.add(icon);

                // Info
                const nameColor = isUnlocked ? '#ffffff' : (canUnlock ? '#ffffaa' : '#888888');
                const name = this.scene.add.text(-220, -10, skillDef.name, {
                    fontSize: '16px', fontFamily: UI_FONT, color: nameColor
                });
                const skillLevel = player.stats.skillLevels[skillInfo.id] || 1;
                const levelText = this.scene.add.text(name.x + name.width + 10, -10, `Lv.${skillLevel}`, {
                    fontSize: '12px', color: '#00ff00', fontFamily: UI_FONT
                });
                // MP消費量がひと目でわかるように説明文の頭に付ける
                // （「MP消費量がわからない」への対応）
                const mpCost = skillDef.mpCost || 0;
                const elInfo = skillDef.element ? ELEMENT_INFO[skillDef.element] : null;
                const elTag = elInfo ? `[${elInfo.icon}${elInfo.name}属性] ` : '';
                // 攻撃スキルは単体/範囲（上限付きは「範囲(最大N体)」）を表示
                let hitTag = '';
                if (skillDef.targetType === 'enemy' && skillDef.damageMult > 0) {
                    if (skillDef.hitType === 'single') hitTag = '[単体] ';
                    else hitTag = skillDef.maxTargets ? `[範囲・最大${skillDef.maxTargets}体] ` : '[範囲] ';
                }
                const descStr = `MP:${mpCost}  ${hitTag}${elTag}${skillDef.description}`;
                const desc = this.scene.add.text(-220, 15, descStr, {
                    fontSize: '9px', color: '#aaaaaa', wordWrap: { width: 255 }, maxLines: 1
                });
                const detailBg = this.scene.add.rectangle(210, 22, 64, 22, 0x244b72, 1)
                    .setStrokeStyle(1, 0x78baff, 1);
                setClippedHitArea(detailBg, () => this.listViewport);
                const detailText = this.scene.add.text(210, 22, '詳細', {
                    fontSize: '10px', fontFamily: UI_FONT, color: '#ffffff'
                }).setOrigin(0.5);
                detailBg.on('pointerdown', (pointer, x, y, event) => {
                    event?.stopPropagation();
                    this.showSkillDetails(skillInfo.id, skillDef);
                });
                container.add([name, levelText, desc, detailBg, detailText]);

                // パッシブスキルのレベル効果表示
                if (skillDef.type === 'passive') {
                    const passiveLv = isUnlocked ? (player.stats.skillLevels[skillInfo.id] || 1) : 0;
                    const passiveEffectStr = this.getPassiveEffectText(skillDef, passiveLv);
                    if (passiveEffectStr) {
                        const passiveEffectText = this.scene.add.text(-220, 29, passiveEffectStr, {
                            fontSize: '9px', color: '#88ffdd', fontFamily: UI_FONT,
                            wordWrap: { width: 255 }, maxLines: 1
                        });
                        container.add(passiveEffectText);
                    }
                }

                // Status / Cost
                let statusTextStr = '';
                let statusColor = '#ffffff';

                if (isUnlocked) {
                    statusTextStr = `セット: [1-${TOTAL_SKILL_SLOTS}]`;
                    statusColor = '#00ff00';
                } else if (canUnlock) {
                    statusTextStr = `Unlock [Enter]: ${cost} Job Exp`;
                    statusColor = player.stats.jobExp >= cost ? '#ffff00' : '#ff5555';
                } else {
                    statusTextStr = `Required Lv.${skillInfo.reqLevel}`;
                    statusColor = '#ff5555';
                }

                const statusText = this.scene.add.text(280, 0, statusTextStr, {
                    fontSize: '11px', fontFamily: UI_FONT, color: statusColor
                }).setOrigin(1, 0.5);
                container.add(statusText);

                // レベルアップボタン (解放済みの場合)
                if (isUnlocked && skillLevel < 10) {
                    // Player.levelUpSkill と同じコスト計算ロジック
                    const unlockCostVal = skillDef.unlockCost || 0;
                    let baseCostVal;
                    if (UNIQUE_SKILLS && UNIQUE_SKILLS[skillInfo.id]) baseCostVal = 1200;
                    else if (unlockCostVal <= 50) baseCostVal = 100;
                    else if (unlockCostVal <= 100) baseCostVal = 200;
                    else if (unlockCostVal <= 300) baseCostVal = 400;
                    else if (unlockCostVal <= 500) baseCostVal = 700;
                    else baseCostVal = 1200;
                    const nextLv = skillLevel + 1;
                    const upCost = baseCostVal * nextLv * nextLv;
                    // 次回コストをボタン内に表示し、右側のセット案内とは別領域に置く。
                    const lvUpBtn = this.scene.add.rectangle(110, 0, 130, 30, 0x00aa00);
                    setClippedHitArea(lvUpBtn, () => this.listViewport);
                    const lvUpTxt = this.scene.add.text(110, 0, `Lv.UP: ${upCost} EXP`, { fontSize: '11px', color: '#ffffff', fontFamily: UI_FONT }).setOrigin(0.5);
                    lvUpBtn.on('pointerover', () => lvUpBtn.setFillStyle(0x00ff00));
                    lvUpBtn.on('pointerout', () => lvUpBtn.setFillStyle(0x00aa00));
                    lvUpBtn.on('pointerdown', (pointer, x, y, event) => {
                        if (event) event.stopPropagation();
                        this.confirmLevelUp(skillInfo.id, upCost);
                    });
                    container.add([lvUpBtn, lvUpTxt]);
                }

                this.listItems.push({
                    isPromotion: false,
                    skillId: skillInfo.id,
                    bg,
                    container,
                    isUnlocked,
                    canUnlock,
                    cost,
                    skillDef
                });
            }

            this.listContainer.add(container);

            // インタラクティブ化 (全アイテム共通)
            const itemHitArea = this.scene.add.rectangle(0, 0, 600, 60, 0x000000, 0);
            setClippedHitArea(itemHitArea, () => this.listViewport);
            container.add(itemHitArea);
            container.sendToBack(itemHitArea);
            container.sendToBack(bg);

            itemHitArea.on('pointerdown', (p, x, y, event) => {
                if (event) event.stopPropagation();
                if (this.scene.isMobile && p.wasTouch) {
                    if (Date.now() <= (this._skipSkillTapUntil || 0)) return;
                    this._pendingSkillTapIndex = index;
                    if (!this._skillTouchDrag || this._skillTouchDrag.id !== p.id) {
                        this._skillTouchDrag = {
                            id: p.id, startY: p.y, startListY: this.listContainer.y, moved: false
                        };
                    }
                    return;
                }
                this.selectedIndex = index;
                this._mobileSkillSelection = this.listItems[index]?.isUnlocked ? index : null;
                this.updateSelection();
                this.handleAction();
            });
        });

        this.updateSelection();
        this.jobExpText.setText(`Job Exp: ${player.stats.jobExp}`);
        this.refreshActiveSkillsDisplay();
    }

    drawListItem(gfx, w, h, fill, fillA, str, strA) {
        gfx.clear();
        gfx.fillStyle(fill, fillA);
        gfx.fillRoundedRect(-w / 2, -h / 2, w, h, 10);
        gfx.lineStyle(2, str, strA);
        gfx.strokeRoundedRect(-w / 2, -h / 2, w, h, 10);
    }

    updateSelection() {
        this.listItems.forEach((item, i) => {
            if (i === this.selectedIndex) {
                this.drawListItem(item.bg, 600, 60, 0x4a90e2, 0.3, 0xffffff, 1);
                item.container.setScale(1.02);

                // Scroll
                const targetY = -(Math.max(0, i - 3) * 70 * (this.listContainer.scaleY || 1));
                this.listContainer.y = targetY;
            } else {
                this.drawListItem(item.bg, 600, 60, 0x1a1a2e, 0.8, 0x444455, 0.5);
                item.container.setScale(1);
            }
        });
    }

    handleAction() {
        const item = this.listItems[this.selectedIndex];
        if (!item) return;

        if (item.isPromotion) {
            if (item.canPromote) {
                this.scene.confirmDialog?.show({
                    title: '転職の確認',
                    message: `${JOBS[item.nextJobId]?.name || '上位職'} に転職しますか？`,
                    confirmLabel: '転職する',
                    onConfirm: () => {
                        this.scene.player.promoteJob(item.nextJobId);
                        this.refreshList();
                    },
                });
            } else {
                if (this.scene.notificationUI) {
                    this.scene.notificationUI.show('転職条件を満たしていません', 'error');
                }
            }
            return;
        }

        if (item.canUnlock) {
            this.scene.confirmDialog?.show({
                title: 'スキル習得の確認',
                message: `${item.skillDef?.name || item.skillId} を習得しますか？\nJob EXP ${item.cost || 0} を消費します。`,
                confirmLabel: '習得する',
                onConfirm: () => {
                    if (this.scene.player.unlockSkill(item.skillId)) this.refreshList();
                },
            });
        } else if (item.isUnlocked) {
            if (this.scene.notificationUI) {
                this.scene.notificationUI.show(`数字キー(1-${TOTAL_SKILL_SLOTS})でセットしてください`, 'info');
            }
        }
    }

    handleLevelUp(skillId) {
        if (this.scene.player.levelUpSkill(skillId)) {
            this.refreshList();
        }
    }

    confirmLevelUp(skillId, cost = null) {
        const item = this.listItems.find(entry => entry.skillId === skillId);
        const skillName = item?.skillDef?.name || skillId;
        if (cost == null) {
            const skillDef = SKILLS[skillId];
            const unlockCost = skillDef?.unlockCost || 0;
            const baseCost = UNIQUE_SKILLS?.[skillId] ? 1200
                : unlockCost <= 50 ? 100
                    : unlockCost <= 100 ? 200
                        : unlockCost <= 300 ? 400
                            : unlockCost <= 500 ? 700 : 1200;
            const nextLevel = (this.scene.player?.stats.skillLevels?.[skillId] || 1) + 1;
            cost = baseCost * nextLevel * nextLevel;
        }
        this.scene.confirmDialog?.show({
            title: 'スキル強化の確認',
            message: `${skillName} を強化しますか？\nJob EXP ${cost} を消費します。`,
            confirmLabel: '強化する',
            onConfirm: () => this.handleLevelUp(skillId),
        });
    }

    handleSetSlot(slot) {
        const item = this.listItems[this.selectedIndex];
        if (!item) return;

        if (item.isUnlocked) {
            this.scene.player.setActiveSkill(slot, item.isQuickItem ? `item:${item.itemId}` : item.skillId);
            this.refreshActiveSkillsDisplay();
            if (this.scene.notificationUI) {
                this.scene.notificationUI.show(`スロット${slot + 1}にセットしました`, 'success');
            }
            if (this.scene.skillBarUI) {
                this.scene.skillBarUI.update(); // 即時反映
            }
        } else {
            if (this.scene.notificationUI) {
                this.scene.notificationUI.show('未解放のスキルです', 'error');
            }
        }
    }

    /**
     * パッシブスキルのレベル効果テキストを生成する
     * @param {object} skillDef - スキル定義オブジェクト
     * @param {number} skillLevel - 現在のスキルレベル（0=未習得）
     * @returns {string} 表示用テキスト（改行区切り）
     */
    getPassiveEffectText(skillDef, skillLevel) {
        if (!skillDef || skillDef.type !== 'passive' || !skillDef.effect) return '';

        const e = skillDef.effect;

        /**
         * 1レベル分のエフェクト値を日本語テキストに変換する
         * @param {number} lv - スキルレベル
         * @returns {string[]} 効果の文字列配列
         */
        const effectLines = (lv) => {
            const lm = 1 + (lv - 1) * 0.3;
            const parts = [];

            // 倍率系（baseBonus = value - 1）
            if (e.atkMult)       parts.push(`攻撃力+${Math.round((e.atkMult - 1) * lm * 100)}%`);
            if (e.defMult)       parts.push(`防御力+${Math.round((e.defMult - 1) * lm * 100)}%`);
            if (e.maxHpMult)     parts.push(`最大HP+${Math.round((e.maxHpMult - 1) * lm * 100)}%`);
            if (e.maxMpMult)     parts.push(`最大MP+${Math.round((e.maxMpMult - 1) * lm * 100)}%`);
            if (e.healPowerMult) parts.push(`回復力+${Math.round((e.healPowerMult - 1) * lm * 100)}%`);
            // cooldownMult / mpCostMult は値が1未満（例: 0.9 → CD-10%）
            if (e.cooldownMult)  parts.push(`CD-${Math.round((1 - e.cooldownMult) * lm * 100)}%`);
            if (e.mpCostMult)    parts.push(`MP消費-${Math.round((1 - e.mpCostMult) * lm * 100)}%`);

            // フラット系
            if (e.speedFlat)       parts.push(`移動速度+${Math.round(e.speedFlat * lm)}`);
            if (e.critChanceFlat)  parts.push(`クリティカル率+${Math.round(e.critChanceFlat * lm * 100)}%`);
            if (e.lifestealFlat)   parts.push(`ライフスティール+${Math.round(e.lifestealFlat * lm * 100)}%`);
            if (e.dodgeChanceFlat) parts.push(`回避率+${Math.round(e.dodgeChanceFlat * lm * 100)}%`);
            if (e.expMultBonus)    parts.push(`経験値+${Math.round(e.expMultBonus * lm * 100)}%`);
            if (e.maxHpFlat)       parts.push(`最大HP+${Math.round(e.maxHpFlat * lm)}`);
            if (e.maxMpFlat)       parts.push(`最大MP+${Math.round(e.maxMpFlat * lm)}`);
            if (e.maxSummonsFlat)  parts.push(`召喚数+${Math.floor(e.maxSummonsFlat * lm)}`);

            return parts;
        };

        const lines = [];

        if (skillLevel === 0) {
            // 未習得：Lv.1取得時の効果を表示
            const lv1Parts = effectLines(1);
            if (lv1Parts.length > 0) {
                lines.push(`Lv.1取得時: ${lv1Parts.join(' / ')}`);
            }
        } else {
            // 現在効果
            const curParts = effectLines(skillLevel);
            if (curParts.length > 0) {
                lines.push(`【現在効果】${curParts.join(' / ')} (Lv.${skillLevel})`);
            }
            // 次レベル効果（最大Lv.10未満のとき）
            if (skillLevel < 10) {
                const nextParts = effectLines(skillLevel + 1);
                if (nextParts.length > 0) {
                    lines.push(`【次Lvで】  ${nextParts.join(' / ')} (Lv.${skillLevel + 1})`);
                }
            }
        }

        return lines.join('\n');
    }

    openJobSkillPreview(jobId) {
        if (this.scene.jobSkillPreviewUI) {
            this.scene.jobSkillPreviewUI.showJob(jobId);
        } else {
            if (!this.jobSkillPreviewUI) {
                this.jobSkillPreviewUI = new JobSkillPreviewUI(this.scene);
            }
            this.jobSkillPreviewUI.showJob(jobId);
        }
    }

    destroy() {
        if (this.wheelHandler && this.scene?.input) {
            this.scene.input.off('wheel', this.wheelHandler);
        }
        if (this.scene?.input) {
            this.scene.input.off('pointerdown', this._skillTouchDown);
            this.scene.input.off('pointermove', this._skillTouchMove);
            this.scene.input.off('pointerup', this._skillTouchUp);
            this.scene.input.off('pointerupoutside', this._skillTouchUp);
        }
        if (this.keyHandler && this.scene?.input?.keyboard) {
            this.scene.input.keyboard.off('keydown', this.keyHandler);
        }
        if (this.jobSkillPreviewUI) {
            this.jobSkillPreviewUI.destroy();
        }
        super.destroy();
    }
}
