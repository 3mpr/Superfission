/**
 * Versioned backups of registered Superfission localStorage values. Callers
 * supply snapshots and apply the resulting writes. IndexedDB, cookies and
 * other non-localStorage stores are outside this format. No DOM or storage
 * access; inject `now` to make an export deterministic.
 *
 * Values stay strings, including JSON: replacement preserves the original
 * spelling and whitespace. An export with secrets is plaintext. Export and
 * restore require independent opt-ins; parsing retains secrets for review.
 */

export interface BackupItemSpec {
    key: string;
    label: string;
    kind: "json" | "text";
    merge?: "replace" | "by-id" | "union";
    secret?: boolean;
}

export const DEFAULT_BACKUP_ITEMS: readonly BackupItemSpec[] = [
    { key: "superfission-appearance-prefs", label: "Appearance", kind: "json" },
    { key: "superfission-accent-palette", label: "Accent palette", kind: "text" },
    { key: "superfission-font-settings", label: "Fonts", kind: "json" },
    { key: "superfission-motion-prefs", label: "Motion", kind: "json" },
    { key: "superfission-animated-background", label: "Animated background", kind: "json" },
    { key: "superfission-wallpaper", label: "Wallpaper", kind: "json" },
    { key: "superfission-newtab-settings", label: "New tab", kind: "json" },
    { key: "superfission-custom-css", label: "Custom CSS", kind: "text" },
    { key: "superfission-vertical-tabs", label: "Vertical tabs", kind: "text" },
    { key: "superfission-ai-remember", label: "Remember AI settings", kind: "text", secret: true },
    { key: "superfission-ai-key", label: "AI key", kind: "text", secret: true },
    { key: "superfission-ai-settings", label: "AI settings", kind: "json", secret: true },
    { key: "superfission-ai-history", label: "AI history", kind: "json", secret: true }
];

export interface BackupEnvelope {
    format: "superfission-backup";
    version: 1;
    /** Unix timestamp in milliseconds. */
    createdAt: number;
    items: Record<string, string>;
}

export interface ParseBackupOptions {
    /** Replaces the default allowlist. Built-in secrets cannot be downgraded. */
    items?: readonly BackupItemSpec[];
    /** UTF-8 bytes of the entire file, default 4 MiB. */
    maxBytes?: number;
}

export interface CreateBackupOptions extends ParseBackupOptions {
    includeSecrets?: boolean;
    now?: number;
}

export interface RestoreOptions {
    items?: readonly BackupItemSpec[];
    includeSecrets?: boolean;
    /** `merge` (default) uses registry rules; other values override them for JSON. */
    strategy?: "merge" | BackupItemSpec["merge"];
}

export interface RestorePlan {
    writes: Record<string, string>;
    skipped: string[];
    conflicts: Array<{ key: string; reason: string }>;
    warnings: string[];
}

const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
const forbidden = new Set(["__proto__", "constructor", "prototype"]);
const builtInSecrets = new Set(
    DEFAULT_BACKUP_ITEMS.filter((item) => item.secret).map((item) => item.key)
);
const encoder = new TextEncoder();

function byteLimit(limit?: number): number {
    return typeof limit === "number" && Number.isFinite(limit)
        ? Math.max(0, Math.floor(limit))
        : DEFAULT_MAX_BYTES;
}

function jsonBytes(value: unknown): number {
    return encoder.encode(JSON.stringify(value)).length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === null || proto === Object.prototype;
}

function validTime(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validEnvelope(
    value: unknown
): value is Omit<BackupEnvelope, "items"> & { items: Record<string, unknown> } {
    return (
        isRecord(value) &&
        Object.keys(value).length === 4 &&
        Object.hasOwn(value, "format") &&
        value.format === "superfission-backup" &&
        Object.hasOwn(value, "version") &&
        value.version === 1 &&
        Object.hasOwn(value, "createdAt") &&
        validTime(value.createdAt) &&
        Object.hasOwn(value, "items") &&
        isRecord(value.items)
    );
}

// Keep custom secret classifications available to summarizeBackup without
// adding any fields to the file or trusting metadata supplied by an import.
const secretKeys = Symbol("secretKeys");
type ClassifiedBackup = BackupEnvelope & { [secretKeys]?: Set<string> };

function envelope(createdAt: number, specs: readonly BackupItemSpec[]): BackupEnvelope {
    const backup: BackupEnvelope = {
        format: "superfission-backup",
        version: 1,
        createdAt,
        items: {}
    };
    const secrets = new Set(builtInSecrets);
    for (const spec of specs) if (spec.secret) secrets.add(spec.key);
    Object.defineProperty(backup, secretKeys, { value: secrets });
    return backup;
}

function secretsOf(backup: ClassifiedBackup): Set<string> {
    return backup[secretKeys] ?? builtInSecrets;
}

// JSON.parse cannot return undefined. Keep valid null distinct from errors.
function decodeJson(value: string): unknown {
    try {
        return JSON.parse(value, (key, entry) => {
            if (forbidden.has(key)) throw new Error("Unsafe JSON key");
            return entry;
        });
    } catch {
        return undefined;
    }
}

/**
 * Export own, registered string values in registry order. `warnings` is a
 * non-enumerable property on the result: JSON.stringify emits only the v1
 * envelope. Invalid JSON is omitted. To fit the compact file, drop largest
 * encoded non-secret entries first, breaking ties last-listed first. Only
 * then trim opted-in secrets. A limit smaller than the empty envelope yields
 * that empty envelope and a warning.
 */
export function createBackup(
    storage: Record<string, string | null>,
    options: CreateBackupOptions = {}
): BackupEnvelope & { readonly warnings: string[] } {
    const specs = options.items ?? DEFAULT_BACKUP_ITEMS;
    const now = options.now === undefined ? Date.now() : options.now;
    const backup = envelope(validTime(now) ? now : 0, specs);
    const warnings: string[] = [];
    const limit = byteLimit(options.maxBytes);
    let bytes = jsonBytes(backup);
    const entries: Array<{ key: string; size: number; secret: boolean }> = [];
    if (bytes > limit) warnings.push("The empty backup exceeds the byte limit.");
    for (const { key, kind } of specs) {
        const secret = secretsOf(backup).has(key);
        if (secret && options.includeSecrets !== true) continue;
        if (forbidden.has(key) || !Object.hasOwn(storage, key) || Object.hasOwn(backup.items, key))
            continue;
        const value = storage[key];
        if (value == null) continue;
        if (typeof value !== "string" || (kind === "json" && decodeJson(value) === undefined)) {
            warnings.push(`Skipped ${key}: invalid ${kind === "json" ? "JSON" : "text"}.`);
            continue;
        }
        const size = jsonBytes(key) + 1 + jsonBytes(value);
        bytes += size + (entries.length ? 1 : 0);
        entries.push({ key, size, secret });
        backup.items[key] = value;
    }
    if (bytes > limit) {
        entries.reverse().sort((a, b) => Number(a.secret) - Number(b.secret) || b.size - a.size);
        let remaining = entries.length;
        for (const { key, size } of entries) {
            if (bytes <= limit) break;
            delete backup.items[key];
            bytes -= size + (--remaining ? 1 : 0);
            warnings.push(`Dropped ${key}: backup exceeds the ${limit} byte limit.`);
        }
    }
    return Object.defineProperty(backup, "warnings", { value: warnings }) as BackupEnvelope & {
        readonly warnings: string[];
    };
}

/**
 * Accept JSON text or an already decoded file. Malformed headers, oversized
 * files and unreadable input fail closed to an empty epoch-dated envelope.
 * Bad items are skipped individually, with diagnostics that omit their values.
 * Raw text is bounded before JSON.parse; object input is measured as compact
 * JSON. No exception from untrusted input escapes this function.
 */
export function parseBackup(
    raw: unknown,
    options: ParseBackupOptions = {}
): { backup: BackupEnvelope; warnings: string[] } {
    const fail = (reason: string) => ({ backup: envelope(0, []), warnings: [reason] });
    try {
        const limit = byteLimit(options.maxBytes);
        const oversized = "Backup exceeds the byte limit.";
        let value = raw;
        if (typeof raw === "string") {
            if (raw.length > limit || encoder.encode(raw).length > limit) return fail(oversized);
            value = JSON.parse(raw);
        }
        if (!validEnvelope(value))
            return fail("Invalid backup format, version, timestamp or items.");
        const specs = options.items ?? DEFAULT_BACKUP_ITEMS;
        const registry = new Map(specs.map((spec) => [spec.key, spec]));
        const backup = envelope(value.createdAt, specs);
        const warnings: string[] = [];
        if (typeof raw !== "string" && jsonBytes(value) > limit) return fail(oversized);
        for (const [key, item] of Object.entries(value.items)) {
            const spec = registry.get(key);
            if (forbidden.has(key) || !spec) {
                warnings.push(`Skipped unsafe or unregistered key: ${key}.`);
            } else if (typeof item !== "string") {
                warnings.push(`Skipped ${key}: expected a string.`);
            } else if (spec.kind === "json" && decodeJson(item) === undefined) {
                warnings.push(`Skipped ${key}: invalid JSON.`);
            } else {
                backup.items[key] = item;
            }
        }
        return { backup, warnings };
    } catch {
        return fail("Could not read backup JSON.");
    }
}

function hasId(value: unknown): value is Record<string, unknown> & { id: string } {
    return isRecord(value) && Object.hasOwn(value, "id") && typeof value.id === "string";
}

function mergeArrays(
    current: unknown,
    incoming: unknown,
    rule: "union" | "by-id"
): string | undefined {
    if (!Array.isArray(current) || !Array.isArray(incoming)) return undefined;
    const combined: unknown[] = [...current, ...incoming];
    if (rule === "union") {
        if (!combined.every((item) => typeof item === "string")) return undefined;
        return JSON.stringify([...new Set(combined)]);
    }
    if (!combined.every(hasId)) return undefined;
    const records = new Map(combined.map((entry) => [entry.id, entry]));
    return JSON.stringify([...records.values()]);
}

/**
 * Plan writes without mutating either snapshot. Only keys in the backup are
 * considered. Text always replaces; JSON defaults to replacement unless the
 * registry specifies an array merge. Merges keep current order, appending
 * new values in file order. The last record for each id wins, so a backup
 * record replaces its current counterpart in place.
 *
 * A conflict also counts as skipped: disallowed secrets, invalid current
 * JSON (even for replacement) and incompatible arrays are left untouched.
 * Invalid or unregistered backup entries get warnings instead of writes.
 */
export function planRestore(
    backup: BackupEnvelope,
    currentStorage: Record<string, string | null>,
    options: RestoreOptions = {}
): RestorePlan {
    const plan: RestorePlan = { writes: {}, skipped: [], conflicts: [], warnings: [] };
    if (!validEnvelope(backup)) {
        plan.warnings.push("Invalid backup envelope.");
        return plan;
    }
    const specs = options.items ?? DEFAULT_BACKUP_ITEMS;
    const registry = new Map(specs.map((spec) => [spec.key, spec]));
    const conflict = (key: string, reason: string) => {
        plan.skipped.push(key);
        plan.conflicts.push({ key, reason });
    };
    for (const [key, value] of Object.entries(backup.items)) {
        const spec = registry.get(key);
        if (forbidden.has(key) || !spec || typeof value !== "string") {
            plan.skipped.push(key);
            plan.warnings.push(`Skipped invalid or unregistered item: ${key}.`);
            continue;
        }
        if ((spec.secret || secretsOf(backup).has(key)) && options.includeSecrets !== true) {
            conflict(key, "Secret restore requires explicit opt-in.");
            continue;
        }
        if (spec.kind === "text") {
            plan.writes[key] = value;
            continue;
        }
        const incoming = decodeJson(value);
        if (incoming === undefined) {
            plan.skipped.push(key);
            plan.warnings.push(`Skipped ${key}: invalid backup JSON.`);
            continue;
        }
        const existing = Object.hasOwn(currentStorage, key) ? currentStorage[key] : null;
        const current = existing == null ? [] : decodeJson(existing);
        if (current === undefined) {
            conflict(key, "Invalid current JSON.");
            continue;
        }
        const rule =
            options.strategy && options.strategy !== "merge" ? options.strategy : spec.merge;
        if (rule === "by-id" || rule === "union") {
            const merged = mergeArrays(current, incoming, rule);
            if (merged === undefined) {
                conflict(key, `Incompatible arrays for ${rule} merge.`);
                continue;
            }
            plan.writes[key] = merged;
        } else {
            plan.writes[key] = value;
        }
    }
    return plan;
}

/** Compact UTF-8 file size and review metadata, without exposing values. */
export function summarizeBackup(backup: BackupEnvelope): {
    itemCount: number;
    bytes: number;
    containsSecrets: boolean;
    createdAt: number;
} {
    const keys = Object.keys(backup.items);
    return {
        itemCount: keys.length,
        bytes: jsonBytes(backup),
        containsSecrets: keys.some((key) => secretsOf(backup).has(key)),
        createdAt: backup.createdAt
    };
}
