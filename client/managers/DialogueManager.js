import { UI_FONT } from '../fontConfig.js';
import { JOBS } from "../data/jobs.js";
import { QUESTS } from "../data/quests.js";
import { enterAbyssLobby } from "../systems/abyssEntry.js";
import { getSafeAreaInsets } from '../utils/safeArea.js';


export default class DialogueManager {
    constructor(scene) {
        this.scene = scene;
        this.isTalking = false;
        this.currentNPC = null;

        const width = scene.isMobile
            ? Math.max(220, Math.min(700, scene.scale.width - 20))
            : 700;
        const height = 180;
        const sceneWidth = scene.scale.width;
        const sceneHeight = scene.scale.height;
        const centerX = sceneWidth / 2;
        const centerY = sceneHeight - height / 2 - 20;

        // 背景ウィンドウ
        this.chatBoxBg = scene.add.rectangle(centerX, centerY, width, height, 0x1a1a2e, 0.95)
            .setOrigin(0.5).setVisible(false).setStrokeStyle(3, 0x4a90e2, 1);
        this.chatBoxInner = scene.add.rectangle(centerX, centerY, width - 6, height - 6, 0x0f3460, 0.8)
            .setOrigin(0.5).setVisible(false);
        this.nameBox = scene.add.rectangle(centerX - width / 2 + 80, centerY - height / 2 + 15, 160, 30, 0x4a90e2, 1)
            .setOrigin(0, 0).setVisible(false).setStrokeStyle(2, 0xffffff, 1);
        this.nameText = scene.add.text(centerX - width / 2 + 90, centerY - height / 2 + 20, '', {
            fontFamily: UI_FONT, fontSize: '12px', color: '#ffffff', stroke: '#000000', strokeThickness: 2
        }).setVisible(false);
        this.chatText = scene.add.text(centerX - width / 2 + 30, centerY - height / 2 + 55, '', {
            fontFamily: UI_FONT, fontSize: '14px', color: '#ffffff', wordWrap: { width: width - 60 }, lineSpacing: 8
        }).setVisible(false);
        this.continueText = scene.add.text(centerX + width / 2 - 100, centerY + height / 2 - 35, 'SPACE で続ける', {
            fontFamily: UI_FONT, fontSize: '11px', color: '#4a90e2'
        }).setOrigin(0.5).setVisible(false);
        this.choiceText = scene.add.text(centerX, centerY + height / 2 - 40, '[Y] はい  /  [N] いいえ', {
            fontFamily: UI_FONT, fontSize: '14px', color: '#ffff00', stroke: '#000000', strokeThickness: 3
        }).setOrigin(0.5).setVisible(false);

        // スクロール固定
        [this.chatBoxBg, this.chatBoxInner, this.nameBox, this.nameText,
        this.chatText, this.continueText, this.choiceText].forEach(obj => obj.setScrollFactor(0));

        this.showNextLine = null;
        this.choiceHandler = null;
        this.typewriterText = '';
        this.typewriterIndex = 0;
        this.typewriterTimer = null;
    }

    startDialogue(npc) {
        if (this.isTalking) return;
        this.isTalking = true;
        this.currentNPC = npc;
        npc.talking = true;

        this.showDialogueUI();
        this.nameText.setText(npc.name || 'NPC');
        this.nameText.setVisible(true);
        this.nameBox.setVisible(true);

        const qm = this.scene.questManager;
        let questId = npc.questId ? String(npc.questId).trim() : null;

        // クエストチェーンを追跡：報告済みなら次のクエストを対象にする
        if (questId && qm.isFinished(questId)) {
            let nextId = QUESTS[questId]?.nextQuest;
            while (nextId && qm.isFinished(nextId)) {
                nextId = QUESTS[nextId]?.nextQuest;
            }
            if (nextId) {
                console.log(`[Dialogue] Following chain from ${questId} to ${nextId}`);
                questId = nextId;
            }
        }

        // --- クエスト受注 ---
        if (questId && !qm.isStarted(questId) && !qm.isCompleted(questId) && !qm.isFinished(questId)) {
            const questDef = qm.scene.cache.json.get('quests')?.[questId] || QUESTS[questId];
            if (questDef) {
                const title = questDef.title || questId;
                this.startTypewriter(`クエスト「${title}」を受けますか？ y/n`);
                this.choiceText.setVisible(true);
                this.showBinaryTouchChoices();

                this.choiceHandler = (event) => {
                    const key = event.key.toLowerCase();
                    if (key === 'y') {
                        qm.startQuest(questId);
                        this.showSystemMessage(`クエスト「${title}」を受注しました！`);
                        if (this.scene.notificationUI) this.scene.notificationUI.show(`クエスト「${title}」を受注しました！`, 'success');
                    } else if (key === 'n') {
                        this.showSystemMessage(`クエスト「${title}」をキャンセルしました。`);
                    } else return;

                    this.choiceText.setVisible(false);
                    this.clearBinaryTouchChoices();
                    this.scene.input.keyboard.off('keydown', this.choiceHandler);
                    this.isTalking = false;
                    npc.talking = false;
                    this.currentNPC = null;
                };
                this.scene.input.keyboard.on('keydown', this.choiceHandler);
                return;
            }
        }

        // --- クエスト報告 ---
        if (questId) {
            const isComp = qm.isCompleted(questId);
            const isFin = qm.isFinished(questId);
            const isStart = qm.isStarted(questId);
            console.log(`[Dialogue] Checking reporting for NPC with questId: ${questId}. status: start=${isStart}, completed=${isComp}, finished=${isFin}`);

            if (isComp) {
                const quest = qm.quests[questId];
                const title = quest?.title || questId;
                this.startTypewriter(`クエスト「${title}」を報告しますか？ y/n`);
                this.choiceText.setVisible(true);
                this.showBinaryTouchChoices();

                this.choiceHandler = (event) => {
                    const key = event.key.toLowerCase();
                    if (key === 'y') {
                        qm.finishQuest(questId);
                        // 転移は updateTeleports が毎フレーム questGate で判定するので、ここで手動解放する必要は無い
                        // （複数クエストの全達成が条件の転移は、最後の1つを報告した時点で自然に開く）
                        this.showSystemMessage(`クエスト「${title}」を報告しました！`);
                        if (this.scene.notificationUI) this.scene.notificationUI.show(`クエスト「${title}」を完了しました！`, 'success');
                    } else if (key === 'n') {
                        this.showSystemMessage(`報告をキャンセルしました`);
                    } else return;

                    this.choiceText.setVisible(false);
                    this.clearBinaryTouchChoices();
                    this.scene.input.keyboard.off('keydown', this.choiceHandler);
                    this.isTalking = false;
                    npc.talking = false;
                    this.currentNPC = null;
                };
                this.scene.input.keyboard.on('keydown', this.choiceHandler);
                return;
            }
        }

        // 報告済みの場合
        const isTutorial = this.scene.currentMapKey === 'tutorial';
        const level = this.scene.player?.stats?.level || 0;
        // チュートリアル中の序盤(Lv10以下)、または輪廻転生直後(job === 'none')は
        // 職業選択NPCと何度でも話して職業を選び直せる。
        const jobIsUnset = this.scene.player?.stats?.job === 'none';
        const canReselect = (isTutorial && level <= 10 || jobIsUnset) && (npc.jobs || npc.jobQuest);

        if (npc.questId && qm.isFinished(npc.questId) && !canReselect) {
            const data = { name: npc.name, dialogue: [`クエスト「${npc.questId}」は達成済みだよ。さらに修行を積んでね！`] };
            this.startTypewriter(`${data.name}: ${data.dialogue[0]}`);
            this.scene.time.delayedCall(2000, () => {
                this.hideDialogueUI();
                this.isTalking = false;
                npc.talking = false;
                this.currentNPC = null;
            });
            return;
        }

        // --- 無限の深淵 挑戦ゲート ---
        if (npc.abyssTrigger) {
            const player = this.scene.player;
            const maxFloor = player?.stats?.abyssMaxFloor || 1;
            let dialogueIndex = 0;
            const dialogueLines = (npc.dialogue && npc.dialogue.length > 0)
                ? npc.dialogue
                : ["果てなき試練【無限の深淵】へと挑むか？"];

            this.showNextLine = () => {
                if (dialogueIndex < dialogueLines.length) {
                    this.startTypewriter(`${npc.name}: ${dialogueLines[dialogueIndex]}`);
                    dialogueIndex++;
                } else {
                    this.scene.input.keyboard.off('keydown-SPACE', this.showNextLine);
                    this.showNextLine = null;

                    this.startTypewriter(`【無限の深淵】の待機室に入りますか？\n(最高到達記録: 第 ${maxFloor} 層 / パーティーの仲間にも通知されます)  [Y] 入る / [N] 準備する`);
                    this.choiceText.setVisible(true);
                    this.showBinaryTouchChoices();

                    this.choiceHandler = (event) => {
                        const key = event.key.toLowerCase();
                        if (key === 'y') {
                            this.choiceText.setVisible(false);
                            this.clearBinaryTouchChoices();
                            this.scene.input.keyboard.off('keydown', this.choiceHandler);
                            this.showSystemMessage("深淵へのゲートが開かれた…！");

                            this.scene.time.delayedCall(800, () => {
                                this.hideDialogueUI();
                                this.isTalking = false;
                                npc.talking = false;
                                this.currentNPC = null;

                                // 待機室へ。パーティーの仲間には「入りました。参加しますか？」が届く。
                                // すでに開始済みで入れない場合は、理由がアクティビティログに出る
                                enterAbyssLobby(this.scene);
                            });
                        } else if (key === 'n') {
                            this.choiceText.setVisible(false);
                            this.clearBinaryTouchChoices();
                            this.scene.input.keyboard.off('keydown', this.choiceHandler);
                            this.showSystemMessage("また覚悟が決まったら声をかけてくれ。");
                            this.scene.time.delayedCall(1200, () => {
                                this.hideDialogueUI();
                                this.isTalking = false;
                                npc.talking = false;
                                this.currentNPC = null;
                            });
                        }
                    };
                    this.scene.input.keyboard.on('keydown', this.choiceHandler);
                }
            };

            this.showNextLine();
            this.scene.input.keyboard.on('keydown-SPACE', this.showNextLine);
            return;
        }

        // --- 転職 ---
        if (npc.jobQuest && JOBS[npc.jobQuest]) {
            const job = JOBS[npc.jobQuest];
            const reselectMsg = (canReselect && qm.isFinished(npc.questId)) ? "【職業再選択】\n" : "";
            this.startTypewriter(`${reselectMsg}職業を「${job.name}」に変更しますか？ y/n`);
            this.choiceText.setVisible(true);
            this.showBinaryTouchChoices();

            this.choiceHandler = (event) => {
                const key = event.key.toLowerCase();
                if (key === 'y') {
                    this.scene.player.setJob(npc.jobQuest);
                    this.showSystemMessage(`職業を「${job.name}」に変更しました！`);
                } else if (key === 'n') {
                    this.showSystemMessage('転職をやめました。');
                } else return;

                this.choiceText.setVisible(false);
                this.clearBinaryTouchChoices();
                this.scene.input.keyboard.off('keydown', this.choiceHandler);
                this.isTalking = false;
                npc.talking = false;
                this.currentNPC = null;
            };
            this.scene.input.keyboard.on('keydown', this.choiceHandler);
            return;
        }

        // --- 職業選択メニュー ---
        if (npc.jobs) {
            // チュートリアル以外（街の職業管理人）では、職業が「なし」のときだけ選べる。
            // すでに職業がある人は「職業リセットの書」を使ってから来てもらう。
            if (!isTutorial && !jobIsUnset) {
                const cur = JOBS[this.scene.player?.stats?.job];
                this.startTypewriter(`${npc.name}: 今の職業は「${cur?.name || '不明'}」だね。職業を変えたいなら、雑貨屋の「職業リセットの書」を使ってからまた来てくれ。`);
                this.scene.time.delayedCall(2500, () => {
                    this.hideDialogueUI();
                    this.isTalking = false;
                    npc.talking = false;
                    this.currentNPC = null;
                });
                return;
            }

            // 基本職業のみ（reqLevelが設定されていないもの）を抽出
            const jobList = Object.values(JOBS).filter(job => !job.reqLevel);
            let jobText = (canReselect && qm.isFinished(npc.questId))
                ? "【職業再選択】チュートリアル中なので何度でも変更可能です。\nどの職業になりますか？\n"
                : "どの職業になりますか？\n";
            jobList.forEach((job, i) => {
                jobText += `[${i + 1}] ${job.name} `;
            });

            this.startTypewriter(jobText);
            this.choiceText.setText('数字キーで選択 (1-' + jobList.length + ') その他でキャンセル');
            this.choiceText.setVisible(true);

            // Touch users need direct choices; numeric keyboard shortcuts remain available.
            if (this.scene.isMobile) this.showJobTouchChoices(jobList);

            const chooseJob = (index) => {
                if (index >= 0 && index < jobList.length) {
                    const selectedJob = jobList[index];
                    const player = this.scene.player;
                    // チュートリアルで初めて職業を選んだときだけ、実際に各画面を
                    // 試せる初期リソースを渡す。職業の選び直しでは再配布しない。
                    const isFirstTutorialJob = this.scene.currentMapKey === 'tutorial' &&
                        !player.stats.tutorialStarterRewardClaimed;

                    player.setJob(selectedJob.id);

                    // 初期装備の付与
                    const jobWeapons = {
                        'fighter': 'beginner_sword',
                        'mage': 'beginner_staff',
                        'tank': 'iron_shield',
                        'ranger': 'wooden_bow',
                        'summoner': 'beginner_staff',
                        'priest': 'beginner_staff',
                        'artisan': 'crafting_hammer'
                    };
                    const weaponId = jobWeapons[selectedJob.id];
                    if (weaponId) {
                        // 職業を選び直すたびに同じ初期武器が増えないよう、持っていなければ渡す
                        const owned = (player.stats.inventory || []).some(e => (typeof e === 'string' ? e : e.id) === weaponId)
                            || Object.values(player.stats.equipment || {}).includes(weaponId);
                        if (!owned) player.addItem(weaponId);
                        player.equipItem(weaponId);
                    }

                    if (isFirstTutorialJob) {
                        player.stats.jobExp += 300;
                        player.stats.statPoints += 5;
                        player.addItem('fire_orb');
                        player.stats.tutorialStarterRewardClaimed = true;
                        player.saveStats();
                        this.scene.notificationUI?.show('チュートリアル報酬: Job EXP 300 / SP 5 / 火の玉', 'success', 5000);
                    }

                    // クエスト「choose_job」の完了
                    if (this.scene.questManager.isStarted('choose_job')) {
                        this.scene.questManager.completeQuest('choose_job');
                    }

                    this.showSystemMessage(`職業を「${selectedJob.name}」に変更しました！`);
                } else {
                    this.showSystemMessage('職業選択をキャンセルしました。');
                }

                this.choiceText.setVisible(false);
                this.choiceText.setText('[Y] はい  /  [N] いいえ'); // 元に戻す
                this.clearJobTouchChoices();
                this.scene.input.keyboard.off('keydown', this.choiceHandler);
                this.isTalking = false;
                npc.talking = false;
                this.currentNPC = null;
            };
            this.choiceHandler = (event) => {
                const index = parseInt(event.key, 10) - 1;
                if (index >= 0 && index < jobList.length) chooseJob(index);
                else chooseJob(-1);
            };
            this._chooseJobFromTouch = chooseJob;
            this.scene.input.keyboard.on('keydown', this.choiceHandler);
            return;
        }

        // --- 通常会話 ---
        let index = 0;
        const data = { name: npc.name, dialogue: npc.dialogue };

        this.showNextLine = () => {
            if (index < data.dialogue.length) {
                this.startTypewriter(`${data.name}: ${data.dialogue[index]}`);
                index++;
            } else {
                this.hideDialogueUI();
                this.scene.input.keyboard.off('keydown-SPACE', this.showNextLine);
                this.isTalking = false;
                npc.talking = false;
                this.currentNPC = null;
            }
        };

        this.showNextLine();
        this.scene.input.keyboard.on('keydown-SPACE', this.showNextLine);
    }

    showJobTouchChoices(jobList) {
        this.clearJobTouchChoices();
        const width = this.scene.scale.width;
        const height = this.scene.scale.height;
        const cols = width < 440 ? 1 : 2;
        const gap = 8;
        const cardW = Math.min(250, (width - 24 - gap * (cols - 1)) / cols);
        const cardH = 48;
        const rows = Math.ceil(jobList.length / cols);
        const panelH = rows * cardH + (rows - 1) * gap + 52;
        const top = Math.max(12, (height - panelH) / 2);
        const panel = this.scene.add.rectangle(width / 2, top + panelH / 2, Math.min(width - 12, cols * cardW + (cols - 1) * gap + 16), panelH, 0x101827, 0.97)
            .setStrokeStyle(2, 0x8bd3ff, 0.95).setScrollFactor(0).setDepth(180000);
        const title = this.scene.add.text(width / 2, top + 24, '職業を選択', {
            fontFamily: UI_FONT, fontSize: '18px', color: '#ffffff', stroke: '#000000', strokeThickness: 3
        }).setOrigin(0.5).setScrollFactor(0).setDepth(180001);
        this.jobTouchObjects = [panel, title];
        const startY = top + 55 + cardH / 2;
        jobList.forEach((job, index) => {
            const col = index % cols;
            const row = Math.floor(index / cols);
            const x = width / 2 + (col - (cols - 1) / 2) * (cardW + gap);
            const y = startY + row * (cardH + gap);
            const bg = this.scene.add.rectangle(x, y, cardW, cardH, 0x213b5b, 1)
                .setStrokeStyle(2, 0x6ebdff, 0.9).setInteractive({ useHandCursor: true })
                .setScrollFactor(0).setDepth(180002);
            const label = this.scene.add.text(x, y, job.name, {
                fontFamily: UI_FONT, fontSize: '15px', color: '#ffffff', align: 'center',
                wordWrap: { width: cardW - 12 }, stroke: '#000000', strokeThickness: 2
            }).setOrigin(0.5).setScrollFactor(0).setDepth(180003);
            bg.on('pointerdown', (pointer, localX, localY, event) => {
                event?.stopPropagation();
                this._chooseJobFromTouch?.(index);
            });
            this.jobTouchObjects.push(bg, label);
        });
    }

    showBinaryTouchChoices() {
        if (!this.scene.isMobile) return;
        this.clearBinaryTouchChoices();
        const width = this.scene.scale.width;
        const height = this.scene.scale.height;
        const safe = getSafeAreaInsets(this.scene);
        const y = height - 45 - safe.bottom;
        // The buttons replace the keyboard hint on touch devices and sit above
        // every HUD/control layer so a joystick or skill button cannot cover them.
        this.choiceText.setVisible(false);
        const makeButton = (x, label, key, color) => {
            const buttonWidth = Math.min(132, (width - 36) / 2);
            const bg = this.scene.add.rectangle(x, y, buttonWidth, 48, color, 1)
                .setStrokeStyle(2, 0xffffff, 0.9).setInteractive({ useHandCursor: true })
                .setScrollFactor(0).setDepth(220000);
            const text = this.scene.add.text(x, y, label, {
                fontFamily: UI_FONT, fontSize: '17px', color: '#ffffff', stroke: '#000000', strokeThickness: 3
            }).setOrigin(0.5).setScrollFactor(0).setDepth(220001);
            bg.on('pointerdown', (pointer, localX, localY, event) => {
                event?.stopPropagation();
                this.choiceHandler?.({ key });
            });
            this.binaryTouchObjects.push(bg, text);
        };
        this.binaryTouchObjects = [];
        makeButton(width / 2 - 62, 'はい', 'y', 0x267344);
        makeButton(width / 2 + 62, 'いいえ', 'n', 0x8c3540);
    }

    clearBinaryTouchChoices() {
        this.binaryTouchObjects?.forEach(object => object.destroy());
        this.binaryTouchObjects = null;
    }

    clearJobTouchChoices() {
        this.jobTouchObjects?.forEach(object => object.destroy());
        this.jobTouchObjects = null;
        this._chooseJobFromTouch = null;
    }

    showDialogueUI() {
        [this.chatBoxBg, this.chatBoxInner, this.chatText, this.continueText].forEach(obj => {
            obj.setVisible(true);
            obj.setAlpha(1);
        });
        this.chatBoxBg.setAlpha(0);
        this.chatBoxInner.setAlpha(0);
        this.scene.tweens.add({ targets: [this.chatBoxBg, this.chatBoxInner], alpha: { from: 0, to: 1 }, duration: 300, ease: 'Power2' });
        this.scene.tweens.add({ targets: this.continueText, alpha: { from: 0.3, to: 1 }, duration: 800, yoyo: true, repeat: -1 });
    }

    hideDialogueUI() {
        this.clearJobTouchChoices();
        this.clearBinaryTouchChoices();
        this.scene.tweens.add({
            targets: [this.chatBoxBg, this.chatBoxInner, this.nameBox, this.nameText, this.chatText, this.continueText, this.choiceText],
            alpha: 0,
            duration: 200,
            onComplete: () => {
                [this.chatBoxBg, this.chatBoxInner, this.nameBox, this.nameText, this.chatText, this.continueText, this.choiceText]
                    .forEach(obj => obj.setVisible(false));
            }
        });
    }

    startTypewriter(text) {
        if (this.typewriterTimer) this.scene.time.removeEvent(this.typewriterTimer);

        this.typewriterText = text;
        this.typewriterIndex = 0;
        this.chatText.setText('');
        this.chatText.setVisible(true);

        this.typewriterTimer = this.scene.time.addEvent({
            delay: 30,
            callback: () => {
                if (this.typewriterIndex < this.typewriterText.length) {
                    this.chatText.setText(this.typewriterText.substring(0, this.typewriterIndex + 1));
                    this.typewriterIndex++;
                } else {
                    this.scene.time.removeEvent(this.typewriterTimer);
                    this.typewriterTimer = null;
                }
            },
            loop: true
        });
    }

    showSystemMessage(text) {
        this.isTalking = true;
        this.showDialogueUI();
        this.nameText.setText('システム');
        this.nameText.setVisible(true);
        this.nameBox.setVisible(true);
        this.continueText.setVisible(false);
        this.startTypewriter(text);

        this.scene.time.delayedCall(2000, () => {
            this.hideDialogueUI();
            this.isTalking = false;
        });
    }
}
