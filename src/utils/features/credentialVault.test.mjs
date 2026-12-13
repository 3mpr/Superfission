import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import test from "node:test";
import {
    VaultError,
    decryptVault,
    encryptVault,
    entriesForOrigin,
    parseVaultEntries,
    redactEntry,
    sanitizeVaultEntry,
    serializeVaultEntries,
    validateMasterPassword
} from "./credentialVault.ts";

const entry = Object.freeze({
    id: "one",
    origin: "https://example.org",
    username: "アリス",
    password: " illustrative 🔑 phrase ",
    title: "Account",
    createdAt: 20,
    updatedAt: 30
});
const master = "sample passphrase 🔐";
const fixed = {
    subtle: webcrypto.subtle,
    salt: Uint8Array.from({ length: 16 }, (_, i) => i),
    iv: Uint8Array.from({ length: 12 }, (_, i) => 255 - i),
    iterations: 100_000,
    now: 123
};

function rejectsWith(promise, code) {
    return assert.rejects(promise, (error) => {
        assert.ok(error instanceof VaultError);
        assert.equal(error.code, code);
        assert.equal(error.message, code);
        return true;
    });
}

test("new entries take injected id/time, strip controls and discard unknown fields", () => {
    const input = {
        origin: "HTTPS://EXAMPLE.org:443/",
        username: "  ア\x01リス ",
        password: " illustrative \n🔑 phrase \x80",
        title: "  Ac\x7fcount  ",
        extra: "discard me"
    };
    assert.deepEqual(sanitizeVaultEntry(input, 20, "one"), { ...entry, updatedAt: 20 });
    assert.ok(sanitizeVaultEntry(input).id);
    const repaired = sanitizeVaultEntry({ ...entry, title: " ", createdAt: NaN, updatedAt: 1 }, 50);
    assert.equal(repaired.createdAt, 50);
    assert.equal(repaired.updatedAt, 50);
    assert.equal("title" in repaired, false);
});

test("field limits and malformed entries", () => {
    const long = "a".repeat(5000);
    const result = sanitizeVaultEntry({ ...entry, username: long, password: long, title: long });
    assert.equal(result.username.length, 320);
    assert.equal(result.password.length, 4096);
    assert.equal(result.title.length, 120);
    for (const fields of [
        { id: " " },
        { id: "bad id" },
        { id: 1 },
        { username: null },
        { password: 123 },
        { password: "\x00\x01" }
    ]) {
        assert.equal(sanitizeVaultEntry({ ...entry, ...fields }), null);
    }
});

test("only credential-free absolute HTTPS origins with no path are stored", () => {
    for (const origin of [
        null,
        "example.org",
        "//example.org",
        "https:example.org",
        "http://example.org",
        "https://example.org/path",
        "https://example.org/a/..",
        "https://example.org?",
        "https://example.org/#x",
        "https://name:pass@example.org",
        "https://@example.org",
        "https://exa\nmple.org",
        "https://example.org\\other"
    ]) {
        assert.equal(sanitizeVaultEntry({ ...entry, origin }), null, String(origin));
    }
});

test("parse/serialize keep the first valid id, repair dates and cap after filtering", () => {
    const input = [
        null,
        {},
        { ...entry, id: undefined },
        { ...entry, password: "" },
        entry,
        { ...entry, id: " one ", password: "later" },
        { ...entry, id: "two", createdAt: -3, updatedAt: "bad" }
    ];
    const expected = [entry, { ...entry, id: "two", createdAt: 0, updatedAt: 0 }];
    assert.deepEqual(parseVaultEntries({ entries: input }), expected);
    assert.deepEqual(JSON.parse(serializeVaultEntries(input)), expected);
    assert.deepEqual(parseVaultEntries(JSON.stringify(input)), expected);
    for (const raw of [null, {}, "bad JSON", "null", { entries: {} }]) {
        assert.deepEqual(parseVaultEntries(raw), []);
    }
    const many = Array.from({ length: 505 }, (_, i) => ({ ...entry, id: String(i) }));
    const capped = parseVaultEntries([...input, ...many]);
    assert.equal(capped.length, 500);
    assert.equal(capped.at(-1).id, "497");
});

test("exact HTTPS origin lookup sorts newest first with stable ties", () => {
    const entries = Object.freeze([
        entry,
        { ...entry, id: "next", updatedAt: 100 },
        { ...entry, id: "last", updatedAt: 100 },
        { ...entry, id: "port", origin: "https://example.org:8443" }
    ]);
    const matches = entriesForOrigin(entries, "https://EXAMPLE.org:443/login?next=/home#form");
    assert.deepEqual(
        matches.map((item) => item.id),
        ["next", "last", "one"]
    );
    assert.deepEqual(entriesForOrigin(entries, "https://example.org:8443/"), [entries[3]]);
    for (const url of [
        "http://example.org",
        "https://sub.example.org",
        "https://example.org.test",
        "https://user@example.org",
        "https://example.org:8080",
        "invalid"
    ]) {
        assert.deepEqual(entriesForOrigin(entries, url), []);
    }
});

test("redaction discards extra fields and shows no password characters or length", () => {
    const redacted = redactEntry({ ...entry, extra: entry.password });
    assert.deepEqual(redacted, { ...entry, password: "••••••••" });
    assert.deepEqual(redactEntry({ ...entry, password: "x" }), redacted);
    assert.ok(!JSON.stringify(redacted).includes(entry.password));
});

test("master password length is inclusive and counts Unicode code points", () => {
    for (const value of [
        null,
        12345678,
        "1234567",
        "🔐".repeat(7),
        "a".repeat(1025),
        "12345678\ud800"
    ]) {
        const result = validateMasterPassword(value);
        assert.equal(result.ok, false);
        assert.ok(result.reason);
    }
    for (const value of ["12345678", "🔐".repeat(1024), master]) {
        assert.deepEqual(validateMasterPassword(value), { ok: true });
    }
});

test("round trip through JSON with default crypto, fresh salt/IV and multi-chunk Unicode data", async () => {
    const entries = [entry, { ...entry, id: "long", password: "雪".repeat(4096) }];
    const first = await encryptVault(entries, master);
    const second = await encryptVault(entries, master);
    assert.equal(first.iterations, 310_000);
    assert.notEqual(first.salt, second.salt);
    assert.notEqual(first.iv, second.iv);
    assert.notEqual(first.ciphertext, second.ciphertext);
    const stored = JSON.stringify(first);
    for (const secret of [master, entry.password, entry.username, entry.origin]) {
        assert.ok(!stored.includes(secret));
    }
    assert.deepEqual(await decryptVault(JSON.parse(stored), master), entries);
});

test("injected bytes and time reproduce an envelope; iteration bounds are enforced", async () => {
    const vault = await encryptVault([], master, fixed);
    assert.deepEqual(vault, {
        format: "superfission-vault",
        version: 1,
        kdf: "PBKDF2-SHA256",
        iterations: 100_000,
        salt: "AAECAwQFBgcICQoLDA0ODw==",
        iv: "//79/Pv6+fj39vX0",
        createdAt: 123,
        ciphertext: vault.ciphertext
    });
    assert.equal(atob(vault.ciphertext).length, 18);
    assert.deepEqual(await encryptVault([], master, { ...fixed, iterations: -1 }), vault);
    assert.deepEqual(await decryptVault(vault, master, { subtle: webcrypto.subtle }), []);
    assert.equal(
        (await encryptVault([], master, { ...fixed, iterations: 5e9 })).iterations,
        1_000_000
    );
});

test("wrong passwords and authenticated data changes share the bad-password error", async () => {
    const vault = await encryptVault([entry], master, fixed);
    await rejectsWith(decryptVault(vault, "different password"), "bad-password");
    const first = vault.ciphertext[0] === "A" ? "B" : "A";
    const ciphertext = first + vault.ciphertext.slice(1);
    await rejectsWith(decryptVault({ ...vault, ciphertext }, master), "bad-password");
    await rejectsWith(decryptVault({ ...vault, createdAt: 124 }, master), "bad-password");
});

test("reject malformed and unsupported envelopes before invoking crypto", async () => {
    const vault = await encryptVault([entry], master, fixed);
    const noCrypto = { subtle: null };
    await rejectsWith(
        decryptVault({ ...vault, version: 2 }, master, noCrypto),
        "unsupported-version"
    );
    for (const value of [null, [], {}, "{}", undefined]) {
        await rejectsWith(decryptVault(value, master, noCrypto), "invalid-format");
    }
    for (const change of [
        { format: "other" },
        { version: "1" },
        { version: undefined },
        { kdf: "wrong" },
        { iterations: 99_999 },
        { iterations: 100_000.5 },
        { iterations: 1_000_001 },
        { iterations: "100000" },
        { createdAt: NaN },
        { createdAt: -1 },
        { salt: null },
        { salt: vault.iv },
        { salt: `${vault.salt.slice(0, -3)}x==` },
        { iv: vault.salt },
        { iv: "!".repeat(16) },
        { ciphertext: "AA==" },
        { ciphertext: {} },
        { ciphertext: `${vault.ciphertext}    ` }
    ]) {
        await rejectsWith(
            decryptVault({ ...vault, ...change }, master, noCrypto),
            "invalid-format"
        );
    }
});

test("invalid encryption inputs and provider failures return fixed typed errors", async () => {
    await rejectsWith(encryptVault([], "short", fixed), "bad-password");
    for (const bad of [{ salt: new Uint8Array(15) }, { iv: new Uint8Array(16) }]) {
        await rejectsWith(encryptVault([], master, { ...fixed, ...bad }), "invalid-format");
    }
    const subtle = {
        importKey() {
            throw new Error(master);
        }
    };
    await rejectsWith(encryptVault([], master, { ...fixed, subtle }), "crypto-unavailable");
    const vault = await encryptVault([], master, fixed);
    await rejectsWith(decryptVault(vault, master, { subtle: null }), "crypto-unavailable");
});
