const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "multi-rpg-accounts-"));
process.env.ACCOUNTS_PATH = path.join(tempDir, "accounts.json");
const repo = require("../services/accountRepoFile");

test("file repository atomically saves, backs up, and recovers valid account data", async () => {
    try {
        assert.equal(await repo.init(), 0);
        const account = { id: "u-one", username: "One", salt: "salt", hash: "hash", createdAt: 1, save: null };
        assert.equal(await repo.insert(account), true);
        assert.equal(await repo.setSave(account.id, { schemaVersion: 1, stats: { level: 12 }, quests: {} }), true);
        assert.equal(JSON.parse(fs.readFileSync(process.env.ACCOUNTS_PATH, "utf8")).accounts.one.save.stats.level, 12);
        assert.ok(fs.existsSync(process.env.ACCOUNTS_PATH + ".bak"));

        fs.writeFileSync(process.env.ACCOUNTS_PATH, "{broken");
        assert.equal(await repo.init(), 1);
        assert.equal((await repo.getById(account.id)).username, "One");
        assert.equal(JSON.parse(fs.readFileSync(process.env.ACCOUNTS_PATH, "utf8")).accounts.one.save.stats.level, 12);

        fs.writeFileSync(process.env.ACCOUNTS_PATH, "{broken");
        fs.writeFileSync(process.env.ACCOUNTS_PATH + ".bak", "{also broken");
        await assert.rejects(repo.init(), /account data recovery failed/);
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
