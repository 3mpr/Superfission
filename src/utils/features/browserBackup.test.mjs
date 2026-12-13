import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_BACKUP_ITEMS,
    createBackup,
    parseBackup,
    planRestore,
    summarizeBackup
} from "./browserBackup.ts";

const now = 1700000000000;
const accent = "superfission-accent-palette";
const prefs = "superfission-appearance-prefs";
const css = "superfission-custom-css";
const envelope = (items) => ({ format: "superfission-backup", version: 1, createdAt: now, items });
const text = (key) => ({ key, label: key, kind: "text" });
const bytes = (file) => Buffer.byteLength(JSON.stringify(file));
const mergeItems = [
    { key: "notes", label: "Notes", kind: "json", merge: "by-id" },
    { key: "tags", label: "Tags", kind: "json", merge: "union" },
    text("theme")
];

test("injected time and registry order make the v1 file deterministic", () => {
    const values = { [accent]: "sage", [prefs]: ' { "density": "compact" } ', [css]: "" };
    const storage = Object.freeze({
        ...values,
        unrelated: "ignored",
        "superfission-wallpaper": null
    });
    const backup = createBackup(storage, { now });
    assert.deepEqual(backup, envelope(values));
    assert.deepEqual(backup.warnings, []);
    const reversed = Object.fromEntries(Object.entries(storage).reverse());
    assert.equal(JSON.stringify(backup), JSON.stringify(createBackup(reversed, { now })));
    assert.equal(createBackup({}, { now: 0 }).createdAt, 0);
    assert.equal(createBackup({}, { now: Number.NaN }).createdAt, 0);
});

test("appearance values round-trip exactly; text replaces and absent keys are untouched", () => {
    const values = {
        [prefs]: '{"radius": "round"}',
        [accent]: "sage",
        "superfission-font-settings": "{}",
        "superfission-motion-prefs": "{}",
        "superfission-animated-background": "{}",
        "superfission-wallpaper": '{"kind":"none"}',
        "superfission-newtab-settings": '{"greetingName":"🌙"}',
        [css]: 'body::after {content:"雪";}\n',
        "superfission-vertical-tabs": "1"
    };
    const file = JSON.stringify(createBackup(values, { now }));
    const { backup, warnings } = parseBackup(file);
    assert.deepEqual(warnings, []);
    assert.deepEqual(backup, envelope(values));
    assert.deepEqual(summarizeBackup(backup), {
        itemCount: 9,
        bytes: Buffer.byteLength(file),
        containsSecrets: false,
        createdAt: now
    });
    const current = Object.freeze({ [accent]: "violet", [prefs]: "{}", unrelated: "keep" });
    assert.deepEqual(planRestore(backup, current), {
        writes: values,
        skipped: [],
        conflicts: [],
        warnings: []
    });
});

test("all AI data requires separate export and restore opt-ins", () => {
    const secrets = {
        "superfission-ai-remember": "1",
        "superfission-ai-key": "private-value",
        "superfission-ai-settings": '{"draft":"private-value"}',
        "superfission-ai-history": "[]"
    };
    const storage = { [accent]: "sage", ...secrets };
    const ordinary = createBackup(storage, { now });
    assert.deepEqual(ordinary.items, { [accent]: "sage" });
    assert.equal(summarizeBackup(ordinary).containsSecrets, false);
    const optedIn = createBackup(storage, { now, includeSecrets: true });
    const { backup } = parseBackup(JSON.stringify(optedIn));
    assert.deepEqual(backup.items, storage);
    assert.equal(summarizeBackup(backup).containsSecrets, true);
    const plan = planRestore(backup, {});
    assert.deepEqual(plan.writes, ordinary.items);
    assert.deepEqual(plan.skipped, Object.keys(secrets));
    assert.deepEqual(
        plan.conflicts.map(({ key }) => key),
        Object.keys(secrets)
    );
    assert.doesNotMatch(JSON.stringify(plan), /private-value/);
    assert.deepEqual(planRestore(backup, {}, { includeSecrets: true }).writes, storage);
    const downgraded = [text("superfission-ai-key")];
    assert.deepEqual(createBackup(storage, { items: downgraded }).items, {});
    assert.deepEqual(planRestore(backup, {}, { items: downgraded }).writes, {});
});

test("custom secret metadata survives parsing with the same registry but stays out of the file", () => {
    const items = [{ ...text("private"), secret: true }];
    const backup = createBackup({ private: "data" }, { now, items, includeSecrets: true });
    assert.equal(summarizeBackup(backup).containsSecrets, true);
    assert.deepEqual(JSON.parse(JSON.stringify(backup)), envelope({ private: "data" }));
    const parsed = parseBackup(JSON.stringify(backup), { items }).backup;
    assert.equal(summarizeBackup(parsed).containsSecrets, true);
    assert.deepEqual(planRestore(parsed, {}, { items }).writes, {});
});

test("invalid JSON is reported without exporting diagnostics or source values", () => {
    const backup = createBackup({ [prefs]: "private-broken-json", [accent]: "ok" }, { now });
    assert.deepEqual(backup.items, { [accent]: "ok" });
    assert.match(backup.warnings[0], /appearance-prefs.*JSON/);
    assert.doesNotMatch(backup.warnings.join(), /private-broken-json/);
    assert.deepEqual(JSON.parse(JSON.stringify(backup)), envelope({ [accent]: "ok" }));
    const inherited = Object.create({ [accent]: "inherited" });
    assert.deepEqual(createBackup(inherited).items, {});
});

test("cap drops largest non-secret first, later ties first, then secrets if necessary", () => {
    const items = [text("a"), text("b"), text("c"), { ...text("s"), secret: true }];
    const storage = { a: "aa", b: "🌕", c: "cc", s: "long private value" };
    const maxBytes = bytes(envelope({ a: storage.a, s: storage.s }));
    const options = { now, items, maxBytes, includeSecrets: true };
    const backup = createBackup(storage, options);
    assert.deepEqual(backup.items, { a: storage.a, s: storage.s });
    assert.equal(bytes(backup), maxBytes);
    assert.equal(backup.warnings.length, 2);
    assert.match(backup.warnings[0], /Dropped b:/);
    assert.match(backup.warnings[1], /Dropped c:/);
    const empty = createBackup(storage, { ...options, maxBytes: bytes(envelope({})) });
    assert.deepEqual(empty.items, {});
    assert.match(empty.warnings.at(-1), /Dropped s:/);
    assert.doesNotMatch(empty.warnings.join(), /private value/);
});

test("byte limits count UTF-8, quoting, keys and envelope for export and both input forms", () => {
    const file = envelope({ [css]: '"月🌙"\n' });
    const maxBytes = bytes(file);
    assert.deepEqual(createBackup(file.items, { now, maxBytes }), file);
    assert.deepEqual(createBackup(file.items, { now, maxBytes: maxBytes - 1 }).items, {});
    for (const raw of [file, JSON.stringify(file)]) {
        assert.deepEqual(parseBackup(raw, { maxBytes }).backup, file);
        const result = parseBackup(raw, { maxBytes: maxBytes - 1 });
        assert.deepEqual(result.backup.items, {});
        assert.match(result.warnings[0], /limit/);
    }
    assert.deepEqual(createBackup({ [css]: "x".repeat(4 * 1024 * 1024) }).items, {});
});

test("pollution keys are rejected even if registered, including inside JSON data", () => {
    const bad = ["__proto__", "constructor", "prototype"];
    const items = [...DEFAULT_BACKUP_ITEMS, ...bad.map(text)];
    const values = Object.fromEntries(bad.map((key) => [key, "danger"]));
    values[prefs] = '{"nested":{"__proto__":{"polluted":true}}}';
    values[accent] = "sage";
    const file = envelope(values);
    const parsed = parseBackup(JSON.stringify(file), { items });
    const safe = { [accent]: "sage" };
    assert.deepEqual(parsed.backup.items, safe);
    assert.equal(parsed.warnings.length, 4);
    assert.deepEqual(createBackup(values, { items }).items, safe);
    assert.deepEqual(planRestore(file, {}, { items }).writes, safe);
    assert.equal(Object.prototype.polluted, undefined);
});

test("unknown keys, non-string values and malformed JSON warn without losing valid siblings", () => {
    const file = envelope({ unknown: "x", [accent]: 42, [prefs]: "broken", [css]: "valid" });
    const { backup, warnings } = parseBackup(file);
    assert.deepEqual(backup.items, { [css]: "valid" });
    assert.equal(warnings.length, 3);
    assert.deepEqual(planRestore(file, {}).writes, backup.items);
});

test("parse rejects junk and malformed headers without throwing", () => {
    const file = envelope({ [accent]: "sage" });
    const cyclic = envelope({});
    cyclic.items.loop = cyclic;
    const throwing = {
        ...file,
        get items() {
            throw new Error("bad getter");
        }
    };
    for (const raw of [
        null,
        undefined,
        Symbol(),
        1n,
        false,
        1,
        [],
        {},
        "",
        "{bad",
        "null",
        "[]",
        cyclic,
        throwing,
        { ...file, format: "other" },
        { ...file, version: "1" },
        { ...file, version: 2 },
        { ...file, createdAt: -1 },
        { ...file, createdAt: Infinity },
        { ...file, createdAt: "1" },
        { ...file, items: [] },
        { ...file, items: null },
        { ...file, items: new Date() },
        { ...file, extra: true },
        Object.create(file)
    ]) {
        const { backup, warnings } = parseBackup(raw);
        assert.deepEqual(backup, { ...envelope({}), createdAt: 0 });
        assert.ok(warnings.length);
    }
});

test("by-id keeps current-only rows and replaces collisions; union dedupes both arrays", () => {
    const current = Object.freeze({
        notes: '[{"id":"a","old":1},{"id":"b"}]',
        tags: '["a","b","a"]',
        theme: "old"
    });
    const backup = envelope({
        notes: '[{"id":"a","new":2},{"id":"c"},{"id":"c","last":true}]',
        tags: '["b","c","c"]',
        theme: "new"
    });
    const plan = planRestore(backup, current, { items: mergeItems });
    assert.deepEqual(JSON.parse(plan.writes.notes), [
        { id: "a", new: 2 },
        { id: "b" },
        { id: "c", last: true }
    ]);
    assert.deepEqual(JSON.parse(plan.writes.tags), ["a", "b", "c"]);
    assert.equal(plan.writes.theme, "new");
    assert.deepEqual(plan.conflicts, []);
    assert.deepEqual(
        planRestore(backup, current, { items: mergeItems, strategy: "replace" }).writes,
        backup.items
    );
    assert.deepEqual(JSON.parse(planRestore(backup, {}, { items: mergeItems }).writes.tags), [
        "b",
        "c"
    ]);
});

test("invalid current JSON conflicts even for replace; text can still be restored", () => {
    const file = envelope({ [prefs]: "{}", [accent]: "sage" });
    const plan = planRestore(file, { [prefs]: "bad", [accent]: "old" });
    assert.deepEqual(plan.writes, { [accent]: "sage" });
    assert.deepEqual(plan.skipped, [prefs]);
    assert.equal(plan.conflicts[0].key, prefs);
    assert.match(plan.conflicts[0].reason, /current JSON/i);
});

test("incompatible array merges do not silently discard records", () => {
    const file = envelope({ notes: '[{"id":1}]', tags: '["ok"]' });
    const plan = planRestore(file, { tags: '["a",2]' }, { items: mergeItems });
    assert.deepEqual(plan.writes, {});
    assert.deepEqual(
        plan.conflicts.map(({ key }) => key),
        ["notes", "tags"]
    );
});
