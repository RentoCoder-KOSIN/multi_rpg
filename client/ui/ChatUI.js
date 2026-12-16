import { isAnyWindowOpen } from '../utils/uiState.js';

const CHANNELS = {
    global: { label: '全体', tag: '全' },
    party: { label: 'チーム', tag: 'チ' },
};
const BUBBLE_MS = 5000;
const BUBBLE_MAX_CHARS = 40;

function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text; // ユーザー入力はHTMLとして解釈させない
    return element;
}

/**
 * MMO風チャット。画面に常時出る小さなログと、タップで開く全画面側のパネルで構成する。
 * 日本語入力と指スクロールをブラウザ標準で扱うため、DOMで描画する。
 */
export default class ChatUI {
    constructor(scene) {
        this.scene = scene;
        this.channel = 'global';
        this.isOpen = false;
        this.unread = { global: 0, party: 0 };
        this.bubbles = new Map();
        this.root = null;
        try {
            this.isHudHidden = localStorage.getItem('multi-rpg-chat-hud-hidden') === 'true';
        } catch {
            this.isHudHidden = false;
        }
    }

    createUI() {
        if (this.root) return;
        this.root = createElement('div', 'chat-layer');
        this.createHud();
        this.createPanel();
        document.body.append(this.root);
        this.blockGameInput();

        this.onLayout = () => this.layout();
        this.onUpdate = () => this.update();
        window.addEventListener('resize', this.onLayout);
        this.scene.scale.on('resize', this.onLayout);
        this.scene.events.on('postupdate', this.onUpdate);
        this.scene.events.once('shutdown', () => this.destroy());

        this.layout();
        this.refresh();
    }

    createHud() {
        this.hud = createElement('button', 'chat-hud');
        this.hud.type = 'button';
        this.hud.setAttribute('aria-label', 'チャットを開く');
        this.hudBadge = createElement('span', 'chat-badge');
        this.hudLog = createElement('span', 'chat-hud-log');
        this.hudHide = createElement('span', 'chat-hide', '×');
        this.hudHide.setAttribute('role', 'button');
        this.hudHide.setAttribute('aria-label', 'チャットログを非表示');
        this.hudHide.addEventListener('click', event => {
            event.stopPropagation();
            this.setHudHidden(true);
        });
        this.hud.append(this.hudBadge, this.hudLog, this.hudHide);
        this.hud.addEventListener('click', () => this.toggle());
        this.root.append(this.hud);

        this.hudRestore = createElement('button', 'chat-restore', '💬');
        this.hudRestore.type = 'button';
        this.hudRestore.setAttribute('aria-label', 'チャットログを表示');
        this.hudRestore.addEventListener('click', () => this.setHudHidden(false));
        this.root.append(this.hudRestore);
    }

    createPanel() {
        this.panel = createElement('section', 'chat-panel');
        this.panel.hidden = true;

        const header = createElement('header', 'chat-tabs');
        this.tabs = {};
        Object.entries(CHANNELS).forEach(([key, { label }]) => {
            const tab = createElement('button', 'chat-tab', label);
            tab.type = 'button';
            tab.badge = createElement('span', 'chat-badge');
            tab.append(tab.badge);
            tab.addEventListener('click', () => this.selectChannel(key));
            this.tabs[key] = tab;
            header.append(tab);
        });
        const close = createElement('button', 'chat-close', '✕');
        close.type = 'button';
        close.setAttribute('aria-label', '閉じる');
        close.addEventListener('click', () => this.toggle());
        header.append(close);

        this.list = createElement('ol', 'chat-list');

        const form = createElement('form', 'chat-form');
        this.input = createElement('input', 'chat-input');
        this.input.type = 'text';
        this.input.maxLength = 300; // サーバー側の上限と同じ
        this.input.enterKeyHint = 'send';
        this.input.autocomplete = 'off';
        const send = createElement('button', 'chat-send', '送信');
        send.type = 'submit';
        form.append(this.input, send);
        form.addEventListener('submit', event => {
            event.preventDefault();
            this.send();
        });

        this.panel.append(header, this.list, form);
        this.root.append(this.panel);
    }

    /** チャット上の操作がゲーム（移動・攻撃・ショートカット）に伝わらないようにする。 */
    blockGameInput() {
        ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'wheel'].forEach(type => {
            this.root.addEventListener(type, event => event.stopPropagation(), { passive: true });
        });
        this.input.addEventListener('keydown', event => {
            event.stopPropagation();
            if (event.key === 'Escape') this.toggle();
            // 変換確定のEnterでは送信しない
            if (event.key === 'Enter' && event.isComposing) event.preventDefault();
        });
        this.input.addEventListener('keyup', event => event.stopPropagation());
        // 移動キーを押したまま入力欄に移ると、押しっぱなし扱いになるのを防ぐ
        this.input.addEventListener('focus', () => this.scene.input.keyboard.resetKeys());
    }

    /** キャンバスの表示位置に重ねる。 */
    layout() {
        if (!this.root) return;
        const rect = this.scene.game.canvas.getBoundingClientRect();
        Object.assign(this.root.style, {
            left: `${rect.left}px`, top: `${rect.top}px`,
            width: `${rect.width}px`, height: `${rect.height}px`,
        });
        this.root.classList.toggle('is-touch', !!this.scene.isMobile);
        this.root.classList.toggle('is-short', rect.height < 460);
        this.root.classList.toggle('is-hud-hidden', this.isHudHidden);
    }

    update() {
        const hide = !this.isOpen && (isAnyWindowOpen(this.scene) || !!this.scene.dialogue?.isTalking);
        if (this.hud.hidden !== hide) this.hud.hidden = hide;
        this.bubbles.forEach(({ bubble, target }, id) => {
            if (!target.active) {
                this.removeBubble(id);
                return;
            }
            bubble.setPosition(target.x, target.y - target.displayHeight / 2 - 30);
            bubble.setVisible(target.visible);
        });
    }

    toggle() {
        this.isOpen = !this.isOpen;
        this.panel.hidden = !this.isOpen;
        this.root.classList.toggle('is-open', this.isOpen);
        if (!this.isOpen) {
            this.input.blur();
            return;
        }
        this.layout();
        this.selectChannel(this.channel);
        // スマホはキーボードが画面を覆うため、入力欄をタップするまで出さない
        if (!this.scene.isMobile) setTimeout(() => this.input.focus(), 0);
    }

    setHudHidden(hidden) {
        this.isHudHidden = !!hidden;
        this.root?.classList.toggle('is-hud-hidden', this.isHudHidden);
        try {
            localStorage.setItem('multi-rpg-chat-hud-hidden', String(this.isHudHidden));
        } catch {
            // The in-game toggle still works when browser storage is unavailable.
        }
    }

    selectChannel(channel) {
        this.channel = channel;
        this.unread[channel] = 0;
        this.input.placeholder = `${CHANNELS[channel].label}にメッセージ`;
        this.refresh();
    }

    send() {
        const text = this.input.value.trim();
        if (!text) return;
        this.scene.networkManager.sendChat(this.channel, text);
        this.input.value = '';
    }

    addMessage(message) {
        if (!this.root) return;
        const isMine = message.fromId === this.scene.networkManager.getPlayerId();
        const isReading = this.isOpen && this.channel === message.channel;
        if (!isMine && !isReading) this.unread[message.channel] += 1;
        this.refresh();
        this.showBubble(message);
        if (!isMine) {
            this.hud.classList.remove('is-new');
            void this.hud.offsetWidth; // 連続受信でも点滅アニメーションを最初から再生する
            this.hud.classList.add('is-new');
        }
    }

    createLine(message, tagName) {
        const channel = message.channel === 'party' ? 'party' : 'global';
        const line = createElement(tagName, `chat-line chat-line--${channel}`);
        line.append(
            createElement('span', 'chat-tag', CHANNELS[channel].tag),
            createElement('span', 'chat-name', `${message.fromName}：`),
            createElement('span', 'chat-text', message.text),
        );
        return line;
    }

    refresh() {
        if (!this.root) return;
        const messages = this.scene.networkManager?.chatMessages || [];

        const recent = messages.slice(-5).map(message => this.createLine(message, 'span'));
        this.hudLog.replaceChildren(...(recent.length
            ? recent
            : [createElement('span', 'chat-line chat-empty', '💬 タップでチャット')]));

        const total = this.unread.global + this.unread.party;
        this.setBadge(this.hudBadge, total);
        this.scene.sideMenuUI?.setChatBadge(total);
        Object.entries(this.tabs).forEach(([key, tab]) => {
            tab.classList.toggle('is-active', key === this.channel);
            this.setBadge(tab.badge, this.unread[key]);
        });

        if (!this.isOpen) return;
        const lines = messages.filter(message => message.channel === this.channel)
            .map(message => this.createLine(message, 'li'));
        this.list.replaceChildren(...lines);
        this.list.scrollTop = this.list.scrollHeight;
    }

    setBadge(element, count) {
        element.textContent = count > 99 ? '99+' : String(count);
        element.hidden = count === 0;
    }

    /** 発言者の頭上に吹き出しを出す。同じ画面にいない相手には出さない。 */
    showBubble({ fromId, text }) {
        const net = this.scene.networkManager;
        const target = fromId === net.getPlayerId() ? this.scene.player : net.getOtherPlayers()[fromId];
        if (!target?.active) return;
        this.removeBubble(fromId);

        const chars = Array.from(text);
        const shortText = chars.length > BUBBLE_MAX_CHARS
            ? `${chars.slice(0, BUBBLE_MAX_CHARS).join('')}…` : text;
        const label = this.scene.add.text(0, 0, shortText, {
            fontSize: '12px', color: '#1c2233', align: 'center',
            wordWrap: { width: 150, useAdvancedWrap: true },
        }).setOrigin(0.5, 1);
        const width = label.width + 16;
        const height = label.height + 10;
        const background = this.scene.add.graphics();
        background.fillStyle(0xffffff, 0.94);
        background.fillRoundedRect(-width / 2, -height + 5, width, height, 8);
        background.fillTriangle(-6, 5, 6, 5, 0, 12);

        const bubble = this.scene.add.container(target.x, target.y - target.displayHeight / 2 - 30,
            [background, label]).setDepth(90000);
        const timer = this.scene.time.delayedCall(BUBBLE_MS, () => this.removeBubble(fromId));
        this.bubbles.set(fromId, { bubble, target, timer });
    }

    removeBubble(id) {
        const entry = this.bubbles.get(id);
        if (!entry) return;
        entry.timer.remove();
        entry.bubble.destroy();
        this.bubbles.delete(id);
    }

    destroy() {
        if (!this.root) return;
        window.removeEventListener('resize', this.onLayout);
        this.scene.scale.off('resize', this.onLayout);
        this.scene.events.off('postupdate', this.onUpdate);
        Array.from(this.bubbles.keys()).forEach(id => this.removeBubble(id));
        this.root.remove();
        this.root = null;
        this.isOpen = false;
    }
}
