import { UI_FONT } from '../../fontConfig.js';
// Creates the HUD and windows of a game scene.
import QuestTrackerUI from '../../ui/QuestTrackerUI.js';
import QuestLogUI from '../../ui/QuestLogUI.js';
import MapNameUI from '../../ui/MapNameUI.js';
import NotificationUI from '../../ui/NotificationUI.js';
import DeathUI from '../../ui/DeathUI.js';
import PlayerStatsUI from '../../ui/PlayerStatsUI.js';
import PlayerHudUI from '../../ui/PlayerHudUI.js';
import PartyLocatorUI from '../../ui/PartyLocatorUI.js';
import SkillBarUI from '../../ui/SkillBarUI.js';
import EquipmentUI from '../../ui/EquipmentUI.js';
import BlacksmithUI from '../../ui/BlacksmithUI.js';
import StatAllocationUI from '../../ui/StatAllocationUI.js';
import SkillManagerUI from '../../ui/SkillManagerUI.js';
import SettingsUI from '../../ui/SettingsUI.js';
import VirtualPadUI from '../../ui/VirtualPadUI.js';
import AIStatsUI from '../../ui/AIStatsUI.js';
import MinimapUI from '../../ui/MinimapUI.js';
import ReincarnationUI from '../../ui/ReincarnationUI.js';
import ObjectiveIndicatorUI from '../../ui/ObjectiveIndicatorUI.js';
import TutorialGuideUI from '../../ui/TutorialGuideUI.js';
import GachaUI from '../../ui/GachaUI.js';
import AchievementUI from '../../ui/AchievementUI.js';
import TradeUI from '../../ui/TradeUI.js';
import KeyGuideWindowUI from '../../ui/KeyGuideWindowUI.js';
import KeyHelpBarUI from '../../ui/KeyHelpBarUI.js';
import SideMenuUI from '../../ui/SideMenuUI.js';
import JobSkillPreviewUI from '../../ui/JobSkillPreviewUI.js';
import CraftingUI from '../../ui/CraftingUI.js';
import FriendWarpDialogUI from '../../ui/FriendWarpDialogUI.js';
import { bindAdminScene } from '../../ui/AdminUI.js';
import { getUILayout } from '../../ui/UILayoutManager.js';
import { createEnemyDebugUI } from '../../utils/enemyDebug.js';
import BossHudUI from '../../ui/BossHudUI.js';
import MonsterCodexUI from '../../ui/MonsterCodexUI.js';
import EquipmentCodexUI from '../../ui/EquipmentCodexUI.js';
import BuildPresetUI from '../../ui/BuildPresetUI.js';
import { setupInputHitAreaDebug } from '../../ui/InputHitAreaDebug.js';

/**
 * Create the HUD and every window except Shop/Inventory/Party (created earlier in create()).
 */
export function createGameUI(scene, config) {
    scene.bossHudUI = new BossHudUI(scene);
    // "[C] talk" prompt. Its position is managed by UILayoutManager ('interactPrompt').
    scene.interactText = scene.add.text(
        0, 0,
        '[C] 会話',
        { fontSize: '16px', color: '#ffff00', fontFamily: UI_FONT, stroke: '#000', strokeThickness: 3 }
    ).setOrigin(0.5).setScrollFactor(0).setVisible(false);

    scene.interactBg = scene.add.rectangle(
        0, 0,
        150, 35, 0x000000, 0.7
    ).setOrigin(0.5).setScrollFactor(0).setVisible(false).setStrokeStyle(2, 0xffff00, 1);

    getUILayout(scene).register('interactPrompt', [scene.interactText, scene.interactBg]);

    if (config.showQuestTracker) scene.questTrackerUI = new QuestTrackerUI(scene, scene.questManager);

    // クエスト専用ウィンドウ（サイドメニュー/Qキーで開く）
    scene.questLogUI = new QuestLogUI(scene, scene.questManager);
    scene.questLogUI.createUI();

    startTutorialQuest(scene);

    // adminモード（Shift+@）が今のシーンのプレイヤーを操作できるように登録する
    bindAdminScene(scene);

    scene.mapNameUI = new MapNameUI(scene, scene.currentMapKey.toUpperCase());
    scene.notificationUI = new NotificationUI(scene);
    scene.deathUI = new DeathUI(scene);
    scene.playerStatsUI = new PlayerStatsUI(scene, scene.player);
    scene.playerHudUI = new PlayerHudUI(scene, scene.player);
    scene.skillBarUI = new SkillBarUI(scene, scene.player);
    scene.equipmentUI = new EquipmentUI(scene);
    scene.equipmentUI.createUI();
    scene.blacksmithUI = new BlacksmithUI(scene);
    scene.blacksmithUI.createUI();
    scene.statAllocationUI = new StatAllocationUI(scene);
    scene.statAllocationUI.createUI();
    scene.skillManagerUI = new SkillManagerUI(scene);
    scene.skillManagerUI.createUI();
    scene.jobSkillPreviewUI = new JobSkillPreviewUI(scene);
    scene.jobSkillPreviewUI.createUI();
    scene.craftingUI = new CraftingUI(scene);
    scene.craftingUI.createUI();
    scene.friendWarpDialogUI = new FriendWarpDialogUI(scene);
    scene.friendWarpDialogUI.createUI();
    scene.gachaUI = new GachaUI(scene);
    scene.gachaUI.createUI();
    scene.settingsUI = new SettingsUI(scene);
    scene.settingsUI.createUI();
    // The old expandable side menu consumed the left edge of the play field.
    // Window shortcuts remain available (I/S/P/Q/K/V/T/O), so keep the game view clear.
    scene.virtualPadUI = new VirtualPadUI(scene);
    scene.aiTrainingEnabled = true; // global reinforcement-learning switch
    scene.aiStatsUI = new AIStatsUI(scene);
    scene.minimapUI = new MinimapUI(scene);
    scene.partyLocatorUI = new PartyLocatorUI(scene);
    scene.reincarnationUI = new ReincarnationUI(scene);
    scene.reincarnationUI.createUI();
    scene.achievementUI = new AchievementUI(scene);
    scene.achievementUI.createUI();
    scene.monsterCodexUI = new MonsterCodexUI(scene);
    scene.monsterCodexUI.createUI();
    scene.equipmentCodexUI = new EquipmentCodexUI(scene);
    scene.equipmentCodexUI.createUI();
    scene.buildPresetUI = new BuildPresetUI(scene);
    scene.buildPresetUI.createUI();
    scene.tradeUI = new TradeUI(scene);
    scene.tradeUI.createUI();
    scene.keyGuideWindowUI = new KeyGuideWindowUI(scene);
    scene.keyGuideWindowUI.createUI();
    scene.keyHelpBarUI = new KeyHelpBarUI(scene);
    scene.sideMenuUI = new SideMenuUI(scene);
    // 「次に何をすればいいか/どこに行けばいいか」を常時示すインジケーター（レベル不問）
    scene.objectiveIndicatorUI = new ObjectiveIndicatorUI(scene);
    // 初心者が各キー／画面の役割をその場で確認できるよう、チュートリアル中だけ表示する。
    if (scene.currentMapKey === 'tutorial') scene.tutorialGuideUI = new TutorialGuideUI(scene);

    setupInputHitAreaDebug(scene);

    // Use touch capability and viewport width so phones/tablets and narrow browser windows
    // get touch-friendly choices and controls. Recheck on rotation/resizing.
    const updateMobileMode = () => {
        const hasTouch = !scene.sys.game.device.os.desktop || (navigator.maxTouchPoints || 0) > 0;
        // Touch capability is stable even when Phaser briefly resizes the canvas
        // while a quest/dialogue UI is opening or closing.
        scene._touchCapable ||= hasTouch;
        scene.isMobile = scene._touchCapable || window.innerWidth <= 768;
        scene.virtualPadUI?.container?.setVisible(scene.isMobile);
        scene.virtualPadUI?.movementContainer?.setVisible(scene.isMobile);
        scene.virtualPadUI?.pageContainer?.setVisible(scene.isMobile &&
            !scene.virtualPadUI?._questExpanded && !scene.virtualPadUI?._mapExpanded);
        scene.skillBarUI?.container?.setVisible(!scene.isMobile);
        scene.keyHelpBarUI?.container?.setVisible(!scene.isMobile);
        document.getElementById('game-sidebar')?.classList.toggle('is-mobile-layout', scene.isMobile);
        if (!scene.isMobile) document.getElementById('game-sidebar')?.classList.remove('mobile-stats-open');
    };
    updateMobileMode();
    window.addEventListener('resize', updateMobileMode);
    scene.scale.on('resize', updateMobileMode);
    scene.events.once('shutdown', () => window.removeEventListener('resize', updateMobileMode));
    scene.events.once('shutdown', () => scene.scale.off('resize', updateMobileMode));
}

// The tutorial map starts the job-selection quest automatically
function startTutorialQuest(scene) {
    const qm = scene.questManager;
    // 報酬追加前に職業を選んでいたセーブデータも、チュートリアルに入った時点で救済する。
    // フラグはPlayerの保存データに入るため、再入場や職業選び直しで重複しない。
    if (scene.currentMapKey === 'tutorial' &&
        scene.player?.stats?.job !== 'none' &&
        !scene.player.stats.tutorialStarterRewardClaimed) {
        scene.player.stats.jobExp += 300;
        scene.player.stats.statPoints += 5;
        scene.player.addItem('fire_orb');
        scene.player.stats.tutorialStarterRewardClaimed = true;
        scene.player.saveStats();
        scene.notificationUI?.show('チュートリアル報酬: Job EXP 300 / SP 5 / 火の玉', 'success', 5000);
    }
    if (scene.currentMapKey === 'tutorial' &&
        !qm.isStarted('choose_job') &&
        !qm.isCompleted('choose_job') &&
        !qm.isFinished('choose_job')) {
        qm.startQuest('choose_job');
    }
}

/**
 * Enemy debug overlay, toggled with the D key.
 */
export function setupEnemyDebug(scene) {
    createEnemyDebugUI(scene);
    scene.showEnemyDebug = false;
    scene.input.keyboard.on('keydown-D', () => {
        scene.showEnemyDebug = !scene.showEnemyDebug;
        if (scene.enemyDebugText) {
            scene.enemyDebugText.setVisible(scene.showEnemyDebug);
        }
        console.log(`[BaseGameScene] Enemy debug: ${scene.showEnemyDebug ? 'ON' : 'OFF'}`);
    });
}
