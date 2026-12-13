/**
 * Opt-in local credential vault. No storage, DOM, network, or retained keys:
 * the caller owns the unlocked entries and persists only EncryptedVault.
 * Inject the clock, id and Web Crypto inputs for deterministic tests.
 */

const MAX_ENTRIES = 500;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 1_000_000;
const DEFAULT_ITERATIONS = 310_000;
const FORMAT = "superfission-vault";
const KDF = "PBKDF2-SHA256";
const VERSION = 1;

export interface VaultEntry {
    id: string;
    origin: string;
    username: string;
    password: string;
    title?: string;
    createdAt: number;
    updatedAt: number;
}

/** Base64 is standard padded base64. Ciphertext includes the 128-bit GCM tag. */
export interface EncryptedVault {
    format: typeof FORMAT;
    version: typeof VERSION;
    kdf: typeof KDF;
    iterations: number;
    salt: string;
    iv: string;
    ciphertext: string;
    createdAt: number;
}

export type VaultErrorCode =
    | "invalid-format"
    | "bad-password"
    | "unsupported-version"
    | "crypto-unavailable";

/** Fixed messages only: never forward provider errors, JSON excerpts or input values. */
export class VaultError extends Error {
    constructor(readonly code: VaultErrorCode) {
        super(code);
        this.name = "VaultError";
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function timestamp(value: unknown, fallback: number): number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

// Require a literal authority before URL parsing: URL repairs missing slashes,
// backslashes and dot segments, which must not turn a path into a stored origin.
function httpsOrigin(value: unknown, allowPath: boolean): string | null {
    if (typeof value !== "string" || value.length > 4096 || /[\\\p{Cc}]/u.test(value)) return null;
    const input = value.trim();
    if (!/^https:\/\/[^/@?#]+(?:[/?#]|$)/i.test(input)) return null;
    if (!allowPath && !/^https:\/\/[^/?#]+\/?$/i.test(input)) return null;
    try {
        const url = new URL(input);
        if (url.protocol !== "https:" || url.username || url.password || url.origin.length > 4096) {
            return null;
        }
        return url.origin;
    } catch {
        return null;
    }
}

function clean(value: string, limit: number): string {
    // Do not split a surrogate pair at the length boundary.
    return value
        .replace(/\p{Cc}/gu, "")
        .slice(0, limit)
        .replace(/[\ud800-\udbff]$/, "");
}

/**
 * Build a fresh entry or repair an existing one. Pass an id to override the
 * input id; new entries without either get a random UUID. Invalid ids,
 * origins, non-string credentials and empty passwords yield null. Empty
 * usernames are allowed. Password whitespace is significant; only control
 * characters are stripped. Missing dates use now; updates never predate creation.
 */
export function sanitizeVaultEntry(raw: unknown, now = Date.now(), id?: string): VaultEntry | null {
    if (!isRecord(raw) || typeof raw.username !== "string" || typeof raw.password !== "string") {
        return null;
    }
    const origin = httpsOrigin(raw.origin, false);
    const password = clean(raw.password, 4096);
    if (!origin || !password) return null;
    const candidate = id ?? (raw.id === undefined ? globalThis.crypto?.randomUUID?.() : raw.id);
    if (typeof candidate !== "string") return null;
    const entryId = candidate.trim();
    if (!entryId || entryId.length > 128 || /[\s\p{Cc}]/u.test(entryId)) return null;
    const title = typeof raw.title === "string" ? clean(raw.title.trim(), 120).trim() : "";
    const createdAt = timestamp(raw.createdAt, timestamp(now, 0));
    return {
        id: entryId,
        origin,
        username: clean(raw.username.trim(), 320).trim(),
        password,
        ...(title ? { title } : {}),
        createdAt,
        updatedAt: Math.max(createdAt, timestamp(raw.updatedAt, createdAt))
    };
}

/**
 * Accept an array, {entries: [...]}, or JSON for either. Skip missing ids
 * rather than generating replacements on every read. Keep the first valid
 * entry per id, in input order, up to 500. Bad creation dates repair to zero.
 */
export function parseVaultEntries(raw: unknown): VaultEntry[] {
    let value = raw;
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return [];
        }
    }
    if (isRecord(value)) value = value.entries;
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const entries: VaultEntry[] = [];
    for (const item of value) {
        if (entries.length >= MAX_ENTRIES) break;
        if (!isRecord(item) || typeof item.id !== "string") continue;
        const entry = sanitizeVaultEntry(item, 0);
        if (!entry || seen.has(entry.id)) continue;
        entries.push(entry);
        seen.add(entry.id);
    }
    return entries;
}

/** Sanitized plaintext JSON for encryption. Do not persist this string. */
export function serializeVaultEntries(entries: readonly VaultEntry[]): string {
    return JSON.stringify(parseVaultEntries(entries));
}

/** Exact HTTPS origin (including port), most recently updated first; stable ties. */
export function entriesForOrigin(entries: readonly VaultEntry[], rawUrl: string): VaultEntry[] {
    const origin = httpsOrigin(rawUrl, true);
    if (!origin) return [];
    return parseVaultEntries(entries)
        .filter((entry) => entry.origin === origin)
        .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Display copy with a fixed mask independent of password content and length. */
export function redactEntry(entry: VaultEntry): VaultEntry {
    const { id, origin, username, title, createdAt, updatedAt } = entry;
    return {
        id,
        origin,
        username,
        password: "••••••••",
        ...(title === undefined ? {} : { title }),
        createdAt,
        updatedAt
    };
}

/** Check 8–1024 Unicode code points, without trimming or truncating a secret. */
export function validateMasterPassword(value: unknown): { ok: boolean; reason?: string } {
    // Bound the allocation even for an untrusted, arbitrarily long string.
    const length =
        typeof value !== "string" ? 0 : value.length > 2048 ? Infinity : [...value].length;
    if (typeof value !== "string" || length < 8) {
        return { ok: false, reason: "Use at least 8 characters." };
    }
    if (length > 1024) {
        return { ok: false, reason: "Use at most 1024 characters." };
    }
    // TextEncoder would silently replace lone surrogates with the same U+FFFD.
    if (/\p{Cs}/u.test(value)) return { ok: false, reason: "Use valid Unicode characters." };
    return { ok: true };
}

/** Avoid passing an entire vault as arguments to String.fromCharCode. */
function base64(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(binary);
}

// A 24 MiB base64 budget covers 500 maximally escaped JSON records. Check
// encoded lengths before allocating, and reject noncanonical padding/bits.
function decode(value: unknown, size?: number): Uint8Array<ArrayBuffer> {
    if (
        typeof value !== "string" ||
        value.length % 4 !== 0 ||
        (size ? value.length !== 4 * Math.ceil(size / 3) : value.length > 24 * 1024 * 1024)
    ) {
        throw new VaultError("invalid-format");
    }
    try {
        const binary = atob(value);
        if ((size ? binary.length !== size : binary.length < 16) || btoa(binary) !== value) {
            throw new VaultError("invalid-format");
        }
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
    } catch {
        throw new VaultError("invalid-format");
    }
}

function randomBytes(size: number, supplied?: Uint8Array): Uint8Array<ArrayBuffer> {
    if (supplied !== undefined) {
        if (!(supplied instanceof Uint8Array) || supplied.length !== size) {
            throw new VaultError("invalid-format");
        }
        return new Uint8Array(supplied);
    }
    try {
        return globalThis.crypto.getRandomValues(new Uint8Array(size));
    } catch {
        throw new VaultError("crypto-unavailable");
    }
}

/** Derive a non-exportable, single-use key. Never propagate provider exceptions. */
async function deriveKey(
    subtle: SubtleCrypto,
    password: string,
    salt: Uint8Array<ArrayBuffer>,
    iterations: number,
    usage: "encrypt" | "decrypt"
): Promise<CryptoKey> {
    if (!validateMasterPassword(password).ok) throw new VaultError("bad-password");
    const bytes = new TextEncoder().encode(password);
    try {
        const material = await subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
        return await subtle.deriveKey(
            { name: "PBKDF2", hash: "SHA-256", salt, iterations },
            material,
            { name: "AES-GCM", length: 256 },
            false,
            [usage]
        );
    } catch {
        throw new VaultError("crypto-unavailable");
    } finally {
        bytes.fill(0);
    }
}

// V1 authenticates the header as a UTF-8 JSON tuple, independent of property
// order in the serialized envelope. The creation time is public but bound.
function gcm(iv: Uint8Array<ArrayBuffer>, iterations: number, createdAt: number): AesGcmParams {
    const header = JSON.stringify([FORMAT, VERSION, KDF, iterations, createdAt]);
    return {
        name: "AES-GCM",
        iv,
        additionalData: new TextEncoder().encode(header),
        tagLength: 128
    };
}

/**
 * Encrypt a sanitized snapshot. Omit salt/iv in production: each save gets
 * fresh random bytes. Fixed values are for deterministic tests only; reusing
 * an IV with the same key breaks GCM. Iterations default to 310,000 and are
 * clamped on write, never silently changed on read.
 */
export async function encryptVault(
    entries: readonly VaultEntry[],
    masterPassword: string,
    options: {
        subtle?: SubtleCrypto;
        salt?: Uint8Array;
        iv?: Uint8Array;
        iterations?: number;
        now?: number;
    } = {}
): Promise<EncryptedVault> {
    const { subtle = globalThis.crypto?.subtle, now = Date.now() } = options;
    if (!subtle) throw new VaultError("crypto-unavailable");
    const salt = randomBytes(16, options.salt);
    const iv = randomBytes(12, options.iv);
    const count = options.iterations ?? DEFAULT_ITERATIONS;
    const iterations = Number.isFinite(count)
        ? Math.min(MAX_ITERATIONS, Math.max(MIN_ITERATIONS, Math.trunc(count)))
        : DEFAULT_ITERATIONS;
    const createdAt = timestamp(now, 0);
    const snapshot = serializeVaultEntries(entries);
    const key = await deriveKey(subtle, masterPassword, salt, iterations, "encrypt");
    const plaintext = new TextEncoder().encode(snapshot);
    try {
        const encrypted = await subtle.encrypt(gcm(iv, iterations, createdAt), key, plaintext);
        return {
            format: FORMAT,
            version: VERSION,
            kdf: KDF,
            iterations,
            salt: base64(salt),
            iv: base64(iv),
            ciphertext: base64(new Uint8Array(encrypted)),
            createdAt
        };
    } catch {
        throw new VaultError("crypto-unavailable");
    } finally {
        plaintext.fill(0);
    }
}

/**
 * Validate the untrusted envelope before key derivation. Authentication
 * failure is reported as bad-password: GCM cannot distinguish a wrong
 * password from tampering. A failed unlock never returns an empty fallback.
 */
export async function decryptVault(
    envelope: unknown,
    masterPassword: string,
    options: { subtle?: SubtleCrypto } = {}
): Promise<VaultEntry[]> {
    if (!isRecord(envelope) || envelope.format !== FORMAT) throw new VaultError("invalid-format");
    const { version, iterations, createdAt } = envelope;
    if (typeof version !== "number" || !Number.isInteger(version))
        throw new VaultError("invalid-format");
    if (version !== VERSION) throw new VaultError("unsupported-version");
    if (
        envelope.kdf !== KDF ||
        typeof iterations !== "number" ||
        !Number.isInteger(iterations) ||
        iterations < MIN_ITERATIONS ||
        iterations > MAX_ITERATIONS ||
        typeof createdAt !== "number" ||
        !Number.isFinite(createdAt) ||
        createdAt < 0
    ) {
        throw new VaultError("invalid-format");
    }
    const salt = decode(envelope.salt, 16);
    const iv = decode(envelope.iv, 12);
    const ciphertext = decode(envelope.ciphertext);
    const { subtle = globalThis.crypto?.subtle } = options;
    if (!subtle || typeof subtle.decrypt !== "function") throw new VaultError("crypto-unavailable");
    const key = await deriveKey(subtle, masterPassword, salt, iterations, "decrypt");
    let plaintext: Uint8Array<ArrayBuffer>;
    try {
        plaintext = new Uint8Array(
            await subtle.decrypt(gcm(iv, iterations, createdAt), key, ciphertext)
        );
    } catch (error) {
        if (isRecord(error) && error.name === "OperationError")
            throw new VaultError("bad-password");
        throw new VaultError("crypto-unavailable");
    }
    try {
        const entries: unknown = JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(plaintext)
        );
        if (!Array.isArray(entries)) throw new VaultError("invalid-format");
        return parseVaultEntries(entries);
    } catch {
        throw new VaultError("invalid-format");
    } finally {
        plaintext.fill(0);
    }
}
