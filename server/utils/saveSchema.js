// The save payload is intentionally versioned at its boundary. Version 1 only
// adds metadata; it preserves all legacy stats and quest fields as-is.
const CURRENT_SAVE_VERSION = 1;

function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function migrateSave(save) {
    if (!isRecord(save) || !isRecord(save.stats)) {
        return { ok: false, error: "セーブデータが不正です" };
    }

    const version = Number.isInteger(save.schemaVersion) ? save.schemaVersion : 0;
    if (version < 0 || version > CURRENT_SAVE_VERSION) {
        return { ok: false, error: "このセーブデータのバージョンには対応していません" };
    }

    // Keep the migration deliberately non-destructive: previous game versions
    // stored stats/quests as open JSON objects and may contain custom fields.
    const migrated = {
        ...save,
        schemaVersion: CURRENT_SAVE_VERSION,
        stats: { ...save.stats },
        quests: isRecord(save.quests) ? { ...save.quests } : {},
    };
    return { ok: true, save: migrated };
}

module.exports = { CURRENT_SAVE_VERSION, migrateSave };
