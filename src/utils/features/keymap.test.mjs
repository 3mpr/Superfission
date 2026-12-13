import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_SHORTCUTS,
    RESERVED_COMBOS,
    detectConflicts,
    formatCombo,
    matchShortcut,
    parseCombo,
    parseKeymap,
    resetKeyBinding,
    resolveKeymap,
    serializeKeymap,
    setKeyBinding
} from "./keymap.ts";

test("defaults are unique, valid, and conflict-free on both platforms", () => {
    const map = resolveKeymap(null);
    assert.equal(Object.keys(map).length, DEFAULT_SHORTCUTS.length);
    assert.equal(map["last-active-tab"], "Mod+Backslash");
    for (const platform of ["mac", "other"]) {
        assert.deepEqual(detectConflicts(map, platform), []);
        for (const { id, label, combo } of DEFAULT_SHORTCUTS) {
            assert.ok(label.trim());
            assert.equal(map[id], combo);
            assert.deepEqual(setKeyBinding({}, id, combo, { platform }), {
                ok: true,
                overrides: {}
            });
        }
    }
});

test("Mod resolves per platform; explicit modifiers keep their meaning", () => {
    const expected = { key: "p", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false };
    assert.deepEqual(parseCombo(" SHIFT + mOd + P "), expected);
    assert.deepEqual(parseCombo("control+Shift+p", "mac"), expected);
    const mac = { ...expected, metaKey: true, ctrlKey: false };
    assert.deepEqual(parseCombo("Mod+Shift+P", "mac"), mac);
    for (const name of ["cmd", "Command", "META"]) {
        assert.deepEqual(parseCombo(`${name}+shift+P`, "other"), mac);
    }
    assert.deepEqual(parseCombo("Option+LEFT"), parseCombo("Alt+ArrowLeft"));
});

test("named, printable and function keys normalize consistently", () => {
    for (const [alias, key] of [
        ["ESC", "Escape"],
        ["return", "Enter"],
        ["right", "ArrowRight"],
        ["up", "ArrowUp"],
        ["down", "ArrowDown"],
        ["spacebar", "Space"],
        [",", "Comma"],
        ["/", "Slash"],
        [".", "Period"],
        ["-", "Minus"],
        ["=", "Equal"],
        ["`", "Backquote"],
        ["[", "BracketLeft"],
        ["]", "BracketRight"],
        ["\\", "Backslash"],
        [";", "Semicolon"],
        ["'", "Quote"],
        ["7", "7"]
    ]) {
        assert.equal(parseCombo(alias)?.key, key);
        assert.equal(matchShortcut({ key: alias }, key), true, alias);
    }
    for (const key of [
        "Tab",
        "Home",
        "End",
        "PageUp",
        "PageDown",
        "Delete",
        "Backspace",
        "Insert"
    ]) {
        assert.equal(parseCombo(key.toLowerCase())?.key, key);
    }
    for (let i = 1; i <= 24; i++) assert.equal(parseCombo(`f${i}`)?.key, `F${i}`);
});

test("invalid chords, duplicate modifiers and non-strings are rejected", () => {
    for (const bad of [
        null,
        undefined,
        3,
        {},
        [],
        "",
        " ",
        "Ctrl",
        "Mod+",
        "Ctrl+ ",
        "+a",
        "Ctrl++P",
        "A+B",
        "Shift+Shift+Q",
        "ctrl+Control+K",
        "Ctrl+Meta+T",
        "ctrl+alt+a",
        "Option+Mod+Shift+A",
        "Cmd+Mod+B",
        "A+B+C+D+E",
        "f0",
        "F01",
        "F25",
        "NoSuchKey",
        "Process",
        "constructor",
        "__proto__",
        "a".repeat(200)
    ]) {
        assert.equal(parseCombo(bad), null, String(bad));
        assert.equal(parseCombo(bad, "mac"), null, String(bad));
        assert.equal(formatCombo(bad), "");
    }
});

test("format uses menu order and platform-specific key labels", () => {
    assert.equal(formatCombo("Shift+Mod+p"), "Ctrl+Shift+P");
    assert.equal(formatCombo("mod+shift+P", "mac"), "⇧⌘P");
    assert.equal(formatCombo("Shift+control+Return", "mac"), "⌃⇧↩");
    assert.equal(formatCombo("Shift+Option+ArrowLeft", "mac"), "⌥⇧←");
    assert.equal(formatCombo("Option+left"), "Alt+Left");
    assert.equal(formatCombo("Mod+Comma", "mac"), "⌘,");
    assert.equal(formatCombo("F12"), "F12");
});

test("match requires exactly the right modifiers, independent of letter case", () => {
    for (const platform of ["mac", "other"]) {
        for (let mask = 0; mask < 16; mask++) {
            const input = {
                key: "P",
                ctrlKey: !!(mask & 1),
                metaKey: !!(mask & 2),
                altKey: !!(mask & 4),
                shiftKey: !!(mask & 8)
            };
            assert.equal(
                matchShortcut(input, "Mod+Shift+p", platform),
                mask === (platform === "mac" ? 10 : 9)
            );
            assert.equal(matchShortcut(input, "Option+P", platform), mask === 4);
            assert.equal(matchShortcut(input, "P", platform), mask === 0);
        }
    }
});

test("match supports event aliases and ignores composition, invalid and unrelated input", () => {
    assert.ok(matchShortcut({ key: "ArrowLeft", altKey: true }, "option+Left"));
    assert.ok(matchShortcut({ key: "LEFT", altKey: true }, "Alt+ArrowLeft"));
    assert.ok(matchShortcut({ key: " " }, "Space"));
    assert.ok(matchShortcut({ key: ",", metaKey: true }, "Mod+Comma", "mac"));
    for (const input of [
        null,
        {},
        { key: "Process" },
        { key: "x", isComposing: true },
        { key: "Y" }
    ]) {
        assert.equal(matchShortcut(input, "X"), false);
    }
    assert.equal(matchShortcut({ key: "x" }, "x+x"), false);
});

test("parse and resolve filter unknown, inherited and invalid bindings", () => {
    const raw = Object.assign(Object.create({ back: "F12" }), {
        reload: "Shift+option+left",
        forward: "ctrl+meta+h",
        custom: "F6",
        downloads: false
    });
    assert.deepEqual(parseKeymap(raw), { reload: "Alt+Shift+ArrowLeft" });
    assert.deepEqual(resolveKeymap(raw), { ...resolveKeymap({}), reload: "Alt+Shift+ArrowLeft" });
    for (const bad of [null, undefined, "[", "null", "false", [], 42, '{"__proto__":"Alt+X"}']) {
        assert.deepEqual(parseKeymap(bad), {});
        assert.equal(serializeKeymap(bad), "{}");
    }
});

test("round trip keeps only overrides and preserves portable vs explicit modifiers", () => {
    const input = { settings: "mod+,", find: "Control+F", back: "shift+mod+b" };
    const serialized = serializeKeymap(resolveKeymap(input));
    assert.deepEqual(JSON.parse(serialized), { find: "Ctrl+F", back: "Mod+Shift+B" });
    assert.deepEqual(parseKeymap(serialized), parseKeymap(input));
    assert.deepEqual(resolveKeymap(serialized), resolveKeymap(input));
    assert.equal(serializeKeymap(serialized), serialized);
});

test("set and reset return fresh overrides; assigning a default drops its override", () => {
    const original = Object.freeze({ back: "F7" });
    const result = setKeyBinding(original, "find", "SHIFT+option+y");
    assert.deepEqual(result, { ok: true, overrides: { back: "F7", find: "Alt+Shift+Y" } });
    Object.freeze(result.overrides);
    assert.deepEqual(resetKeyBinding(result.overrides, "find"), original);
    assert.deepEqual(resetKeyBinding(result.overrides, "unknown"), result.overrides);
    assert.deepEqual(setKeyBinding(result.overrides, "find", "mod+f"), {
        ok: true,
        overrides: original
    });
    assert.equal(resolveKeymap(resetKeyBinding(original, "back")).back, "Alt+ArrowLeft");
});

test("conflict groups use platform, aliases, modifier order and all ids", () => {
    const map = {
        a: "Mod+Shift+X",
        b: "Shift+Control+x",
        c: "Cmd+Shift+X",
        d: "Ctrl+Shift+X",
        e: "Alt+Left",
        f: "Option+ArrowLeft",
        g: "oops",
        h: "oops"
    };
    assert.deepEqual(detectConflicts(map), [
        ["a", "b", "d"],
        ["e", "f"]
    ]);
    assert.deepEqual(detectConflicts(map, "mac"), [
        ["a", "c"],
        ["b", "d"],
        ["e", "f"]
    ]);
});

test("set checks active defaults and overrides, ignoring unrelated imported conflicts", () => {
    const overrides = Object.freeze({ find: "Mod+T" });
    assert.deepEqual(setKeyBinding(overrides, "reload", "control+t"), {
        ok: false,
        error: "conflict",
        conflicts: ["new-tab", "find"],
        overrides
    });
    assert.equal(setKeyBinding(overrides, "reload", "Mod+F").ok, true);
    assert.equal(setKeyBinding(overrides, "reload", "Ctrl+T", { platform: "mac" }).ok, true);
    assert.equal(setKeyBinding({}, "reload", "Cmd+T", { platform: "mac" }).error, "conflict");
    assert.equal(setKeyBinding(overrides, "constructor", "F8").error, "unknown-id");
    assert.deepEqual(setKeyBinding(overrides, "find", "Ctrl+"), {
        ok: false,
        error: "invalid",
        overrides
    });
});

test("reserved shortcuts are rejected by default with a platform-aware opt-out", () => {
    for (const combo of RESERVED_COMBOS) {
        assert.deepEqual(setKeyBinding({}, "back", combo), {
            ok: false,
            error: "reserved",
            overrides: {}
        });
        const allowed = setKeyBinding({}, "back", combo, { rejectReserved: false });
        assert.equal(allowed.ok, true);
        assert.deepEqual(parseKeymap(serializeKeymap(allowed.overrides)), { back: combo });
    }
    assert.equal(setKeyBinding({}, "back", "shift+control+r").error, "reserved");
    assert.equal(setKeyBinding({}, "back", "command+l", { platform: "mac" }).error, "reserved");
    assert.equal(setKeyBinding({}, "back", "Ctrl+Q", { platform: "mac" }).ok, true);
});
