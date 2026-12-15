// アカウント保存先: data/accounts.json（DATABASE_URL が無いときのローカル開発用）
// 書き込みは「一時ファイルに書いてからrename」で、途中で落ちてもファイルが壊れない。
const fs = require("fs");
const path = require("path");
const { ACCOUNTS_PATH } = require("../config");

let db = { accounts: {} }; // usernameLower -> account
let saveTimer = null;
const BACKUP_PATH = ACCOUNTS_PATH + ".bak";

function parseDatabase(filePath) {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object" || !parsed.accounts || typeof parsed.accounts !== "object" || Array.isArray(parsed.accounts)) {
        throw new Error("invalid account database structure");
    }
    return parsed;
}

function writeNow() {
    saveTimer = null;
    const tmp = ACCOUNTS_PATH + ".tmp";
    try {
        fs.mkdirSync(path.dirname(ACCOUNTS_PATH), { recursive: true });
        const content = JSON.stringify(db);
        fs.writeFileSync(tmp, content, { mode: 0o600 });
        fs.renameSync(tmp, ACCOUNTS_PATH);
        // Back up the newly committed state. A failure here must not misreport
        // the already completed primary save as failed.
        try { fs.copyFileSync(ACCOUNTS_PATH, BACKUP_PATH); }
        catch (backupError) { console.error("[accounts] backup write failed:", backupError.message); }
    } catch (err) {
        console.error("[accounts] write failed:", err.message);
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) { /* best effort cleanup */ }
        throw err;
    }
}

// セーブは頻繁に来るので、少しまとめてから書く
function scheduleWrite(immediate = false) {
    if (immediate) {
        if (saveTimer) clearTimeout(saveTimer);
        writeNow();
        return;
    }
    if (!saveTimer) saveTimer = setTimeout(() => {
        try { writeNow(); } catch (_) { /* failure is logged; next save/flush retries */ }
    }, 1500);
}

function findById(id) {
    return Object.values(db.accounts).find(a => a.id === id) || null;
}

module.exports = {
    name: "file",

    async init() {
        if (fs.existsSync(ACCOUNTS_PATH)) {
            try {
                db = parseDatabase(ACCOUNTS_PATH);
            } catch (primaryError) {
                try {
                    const recovered = parseDatabase(BACKUP_PATH);
                    try { fs.renameSync(ACCOUNTS_PATH, ACCOUNTS_PATH + ".broken-" + Date.now()); } catch (_) { /* preserve when possible */ }
                    db = recovered;
                    writeNow();
                    console.warn("[accounts] restored account data from backup after primary file corruption");
                } catch (backupError) {
                    console.error("[accounts] primary and backup are unreadable; refusing to start with an empty account store");
                    throw new Error("account data recovery failed", { cause: primaryError });
                }
            }
        } else if (fs.existsSync(BACKUP_PATH)) {
            db = parseDatabase(BACKUP_PATH);
            writeNow();
        }
        return Object.keys(db.accounts).length;
    },

    async getByName(lower) { return db.accounts[lower] || null; },
    async getById(id) { return findById(id); },

    async insert(account) {
        const key = account.username.toLowerCase();
        if (db.accounts[key]) return false;
        db.accounts[key] = account;
        try { scheduleWrite(true); } catch (err) { delete db.accounts[key]; throw err; }
        return true;
    },

    async updateCredentials(id, salt, hash) {
        const a = findById(id);
        if (!a) return;
        const previousSalt = a.salt;
        const previousHash = a.hash;
        a.salt = salt;
        a.hash = hash;
        try { scheduleWrite(true); } catch (err) { a.salt = previousSalt; a.hash = previousHash; throw err; }
    },

    async setSave(id, save) {
        const a = findById(id);
        if (!a) return false;
        const previousSave = a.save;
        a.save = save;
        // A successful save response now means the atomic file replacement completed.
        try { scheduleWrite(true); } catch (err) { a.save = previousSave; throw err; }
        return true;
    },

    async flush() {
        if (saveTimer) { clearTimeout(saveTimer); writeNow(); }
    },
};
