import assert from "node:assert/strict";
import test from "node:test";
import {
    COMPOSER_DEFAULT_COLS,
    COMPOSER_HINT_TEXT,
    COMPOSER_MAX_ROWS,
    COMPOSER_MIN_ROWS,
    composerCanSend,
    composerHint,
    computeComposerRows,
    shouldSendOnEnter,
} from "./composerState.ts";

test("exported defaults are 2/10 rows, 40 cols, and the documented hint text", () => {
    assert.equal(COMPOSER_MIN_ROWS, 2);
    assert.equal(COMPOSER_MAX_ROWS, 10);
    assert.equal(COMPOSER_DEFAULT_COLS, 40);
    assert.equal(COMPOSER_HINT_TEXT, "Enter to send · Shift+Enter for new line");
});

test("shouldSendOnEnter sends only for plain Enter", () => {
    assert.equal(shouldSendOnEnter({ key: "Enter" }), true);
    assert.equal(
        shouldSendOnEnter({ key: "Enter", shiftKey: false, isComposing: false, ctrlKey: false, metaKey: false, altKey: false }),
        true
    );
});

test("shouldSendOnEnter never sends for Shift/Ctrl/Meta/Alt-modified Enter", () => {
    for (const mod of ["shiftKey", "ctrlKey", "metaKey", "altKey"]) {
        assert.equal(shouldSendOnEnter({ key: "Enter", [mod]: true }), false, mod);
    }
});

test("shouldSendOnEnter never sends while IME composition is in progress", () => {
    assert.equal(shouldSendOnEnter({ key: "Enter", isComposing: true }), false);
    assert.equal(shouldSendOnEnter({ key: "Enter", keyCode: 229 }), false);
    // Any truthy composition flag blocks (fail-safe for malformed events).
    assert.equal(shouldSendOnEnter({ key: "Enter", isComposing: 1 }), false);
});

test("shouldSendOnEnter rejects other keys and junk events", () => {
    for (const event of [
        { key: "a" },
        { key: "Escape" },
        { key: " " },
        { key: "enter" },
        { key: "Return" },
        { key: "" },
        {},
        { key: 13 },
        null,
        undefined,
        "Enter",
        13,
    ]) {
        assert.equal(shouldSendOnEnter(event), false, JSON.stringify(event));
    }
});

test("computeComposerRows: empty and single-line text sit at the 2-row minimum", () => {
    assert.equal(computeComposerRows(""), 2);
    assert.equal(computeComposerRows("hello"), 2);
    assert.equal(computeComposerRows("x".repeat(40)), 2);
});

test("computeComposerRows: explicit newlines and paragraphs add rows", () => {
    assert.equal(computeComposerRows("a\nb"), 2);
    assert.equal(computeComposerRows("a\nb\nc"), 3);
    assert.equal(computeComposerRows("a\n"), 2);
    assert.equal(computeComposerRows("a\n\n\nb"), 4);
    // CRLF / CR normalize to LF before counting.
    assert.equal(computeComposerRows("a\r\nb\rc"), 3);
    // Wrapped paragraphs sum: 50 chars at 40 cols = 2 rows each.
    assert.equal(computeComposerRows(`${"x".repeat(50)}\n${"y".repeat(50)}`), 4);
});

test("computeComposerRows: char-wrap estimate at 40 default cols", () => {
    assert.equal(computeComposerRows("x".repeat(41)), 2);
    assert.equal(computeComposerRows("x".repeat(80)), 2);
    assert.equal(computeComposerRows("x".repeat(81)), 3);
    assert.equal(computeComposerRows("x".repeat(120)), 3);
});

test("computeComposerRows clamps to min/max (defaults 2/10)", () => {
    assert.equal(computeComposerRows(Array.from({ length: 20 }, () => "line").join("\n")), 10);
    assert.equal(computeComposerRows("x".repeat(500)), 10);
    assert.equal(computeComposerRows("hello", { minRows: 4 }), 4);
    assert.equal(computeComposerRows("a\nb\nc\nd\ne", { maxRows: 3 }), 3);
    // maxRows below minRows is raised to minRows.
    assert.equal(computeComposerRows("a\nb\nc\nd", { minRows: 2, maxRows: 1 }), 2);
});

test("computeComposerRows honours custom cols/min/max", () => {
    assert.equal(computeComposerRows("x".repeat(25), { cols: 10 }), 3);
    assert.equal(computeComposerRows("x".repeat(25), { cols: 10, minRows: 1 }), 3);
    assert.equal(computeComposerRows("", { cols: 10, minRows: 1 }), 1);
    assert.equal(computeComposerRows("", { minRows: 3 }), 3);
    assert.equal(computeComposerRows("x".repeat(21), { cols: 10, minRows: 1, maxRows: 2 }), 2);
});

test("computeComposerRows: non-string text and junk options fall back to defaults", () => {
    for (const junk of [null, undefined, 42, {}, [], true]) {
        assert.equal(computeComposerRows(junk), 2, String(junk));
        assert.equal(computeComposerRows(junk, { minRows: 4 }), 4, String(junk));
    }
    // Invalid cols fall back to 40: 81 chars still needs 3 rows.
    for (const cols of [0, -5, NaN, Infinity, "10", null]) {
        assert.equal(computeComposerRows("x".repeat(81), { cols }), 3, String(cols));
    }
    assert.equal(computeComposerRows("", { minRows: NaN }), 2);
    assert.equal(computeComposerRows("", { minRows: 0 }), 1);
    assert.equal(computeComposerRows("a\nb\nc", { maxRows: "x" }), 3);
    assert.equal(computeComposerRows("hello", null), 2);
});

test("composerCanSend: text or images, unless busy/composing/invalid", () => {
    assert.equal(composerCanSend({ text: "hi" }), true);
    assert.equal(composerCanSend({ text: "  hi  " }), true);
    assert.equal(composerCanSend({ text: "" }), false);
    assert.equal(composerCanSend({ text: " \n\t " }), false);
    assert.equal(composerCanSend({}), false);
    assert.equal(composerCanSend({ text: "hi", busy: true }), false);
    assert.equal(composerCanSend({ text: "hi", busy: false }), true);
    assert.equal(composerCanSend({ text: "hi", valid: false }), false);
    assert.equal(composerCanSend({ text: "hi", valid: true }), true);
    assert.equal(composerCanSend({ text: "hi", isComposing: true }), false);
});

test("composerCanSend: images alone can send; junk state cannot", () => {
    assert.equal(composerCanSend({ text: "", hasImages: true }), true);
    assert.equal(composerCanSend({ hasImages: true }), true);
    assert.equal(composerCanSend({ text: "", hasImages: false }), false);
    assert.equal(composerCanSend({ text: "", hasImages: ["img.png"] }), true);
    assert.equal(composerCanSend({ text: "", hasImages: [] }), false);
    assert.equal(composerCanSend({ text: "", hasImages: 2 }), true);
    assert.equal(composerCanSend({ text: "", hasImages: 0 }), false);
    assert.equal(composerCanSend({ text: "", hasImages: true, busy: true }), false);
    assert.equal(composerCanSend({ text: 42 }), false);
    assert.equal(composerCanSend({ text: 42, hasImages: true }), true);
    for (const junk of [null, undefined, "hi", 42, []]) {
        assert.equal(composerCanSend(junk), false, String(junk));
    }
});

test("composerHint: idle shows Enter-to-send regardless of text/valid", () => {
    const idle = { code: "enter-to-send", text: COMPOSER_HINT_TEXT, visible: true };
    assert.deepEqual(composerHint({}), idle);
    assert.deepEqual(composerHint({ text: "hi" }), idle);
    assert.deepEqual(composerHint({ text: "", valid: false }), idle);
    assert.deepEqual(composerHint({ busy: false, isComposing: false }), idle);
    // Non-object state is treated as idle.
    assert.deepEqual(composerHint(null), idle);
    assert.deepEqual(composerHint(undefined), idle);
});

test("composerHint: hidden while composing or busy, composing wins", () => {
    assert.deepEqual(composerHint({ isComposing: true }), { code: "composing", text: "", visible: false });
    assert.deepEqual(composerHint({ busy: true }), { code: "busy", text: "", visible: false });
    assert.deepEqual(composerHint({ busy: true, isComposing: true }), {
        code: "composing",
        text: "",
        visible: false,
    });
    assert.deepEqual(composerHint({ text: "hi", busy: true }), { code: "busy", text: "", visible: false });
});
