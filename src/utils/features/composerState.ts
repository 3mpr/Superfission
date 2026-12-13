/**
 * Composer behaviour helpers (OpenCode-style chat composer):
 * plain Enter sends, Shift+Enter inserts a newline, and the textarea
 * auto-grows between a minimum and maximum number of rows. Pure and
 * deterministic: no DOM, storage, or imports. Every input is treated
 * defensively — junk keys, modifiers, text, and options degrade to the
 * safe default documented per function instead of throwing.
 *
 * Decisions where the shape left room:
 * - `shouldSendOnEnter` sends only for the exact key `"Enter"` with no
 *   Shift/Ctrl/Meta/Alt modifier and no IME composition in progress.
 *   Any truthy modifier/composition flag blocks sending (fail-safe: a
 *   malformed event never sends), and the legacy IME `keyCode` 229 also
 *   blocks. Non-object events and non-string keys never send. `"Return"`
 *   and other key names are not treated as Enter.
 * - `computeComposerRows` uses a simple character-wrap estimate, not a
 *   word-aware or grapheme-aware layout: CRLF/CR normalize to LF, each
 *   paragraph (text between newlines) needs
 *   `max(1, ceil(paragraph.length / cols))` rows using JS string length,
 *   and the paragraph counts are summed and clamped to [minRows,
 *   maxRows]. Defaults are 2/10 rows and 40 columns, so an empty or
 *   single-line composer starts two rows tall. Non-string text, or
 *   invalid options, fall back to the defaults; a resolved maxRows below
 *   minRows is raised to minRows.
 * - `composerCanSend` accepts a state record: it can send when the user
 *   is not busy, not composing, not explicitly invalid (`valid` is
 *   anything other than literal `false`), and either the text has
 *   non-whitespace content or images are attached. `hasImages` counts a
 *   boolean `true`, a positive number, or a non-empty array.
 * - `composerHint` is independent of text/images/valid: while composing
 *   or busy it reports a hidden hint (empty text); otherwise it offers
 *   the Enter-to-send hint. Composing outranks busy when both apply.
 */

export const COMPOSER_MIN_ROWS = 2;
export const COMPOSER_MAX_ROWS = 10;
export const COMPOSER_DEFAULT_COLS = 40;
export const COMPOSER_HINT_TEXT = "Enter to send · Shift+Enter for new line";

/** Anything with KeyboardEvent-like fields; all fields are optional. */
export interface ComposerKeyEventLike {
    key?: unknown;
    keyCode?: unknown;
    shiftKey?: unknown;
    ctrlKey?: unknown;
    metaKey?: unknown;
    altKey?: unknown;
    isComposing?: unknown;
}

export interface ComposerRowsOptions {
    cols?: unknown;
    minRows?: unknown;
    maxRows?: unknown;
}

/** State record accepted by composerCanSend / composerHint. */
export interface ComposerSendState {
    text?: unknown;
    hasImages?: unknown;
    busy?: unknown;
    valid?: unknown;
    isComposing?: unknown;
}

export type ComposerCanSendState = ComposerSendState;

export type ComposerHintCode = "enter-to-send" | "composing" | "busy";

export interface ComposerHint {
    code: ComposerHintCode;
    text: string;
    visible: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function isTruthy(value: unknown): boolean {
    return !!value;
}

function finiteNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * True only for a plain Enter press: `key === "Enter"`, no Shift/Ctrl/
 * Meta/Alt modifier, no IME composition (`isComposing` or legacy
 * `keyCode` 229), on an object event. Everything else — other keys,
 * modified Enter, composing Enter, junk events — returns false, so
 * callers can let the textarea handle those presses natively (newline,
 * IME confirmation, browser shortcuts).
 */
export function shouldSendOnEnter(eventLike: ComposerKeyEventLike): boolean {
    if (!isRecord(eventLike)) return false;
    if (eventLike.key !== "Enter") return false;
    if (eventLike.keyCode === 229) return false;
    if (isTruthy(eventLike.isComposing)) return false;
    if (
        isTruthy(eventLike.shiftKey) ||
        isTruthy(eventLike.ctrlKey) ||
        isTruthy(eventLike.metaKey) ||
        isTruthy(eventLike.altKey)
    ) {
        return false;
    }
    return true;
}

function resolveRowsBound(value: unknown, fallback: number): number {
    const num = finiteNumber(value);
    if (num === null) return fallback;
    return Math.max(1, Math.floor(num));
}

/**
 * Rows a composer textarea should show for `text`: explicit newlines
 * plus, per paragraph, a character-wrap estimate of
 * `ceil(length / cols)` rows (empty paragraphs count once), summed and
 * clamped to [minRows, maxRows]. This is an estimate only — word-aware
 * wrapping, tabs, and wide glyphs are not modelled. Defaults: cols 40,
 * minRows 2, maxRows 10. Non-string text returns the resolved minRows;
 * invalid options fall back to the defaults, and maxRows is raised to
 * minRows when it would otherwise be smaller.
 */
export function computeComposerRows(text: unknown, options?: ComposerRowsOptions): number {
    const record: Record<string, unknown> = isRecord(options) ? options : {};
    const colsValue = finiteNumber(record.cols);
    const cols = colsValue !== null && colsValue > 0 ? Math.max(1, Math.floor(colsValue)) : COMPOSER_DEFAULT_COLS;
    const minRows = resolveRowsBound(record.minRows, COMPOSER_MIN_ROWS);
    const maxRows = Math.max(resolveRowsBound(record.maxRows, COMPOSER_MAX_ROWS), minRows);
    if (typeof text !== "string") return minRows;
    const normalized = text.replace(/\r\n?/g, "\n");
    let rows = 0;
    for (const paragraph of normalized.split("\n")) {
        rows += paragraph.length === 0 ? 1 : Math.ceil(paragraph.length / cols);
    }
    return Math.min(maxRows, Math.max(minRows, rows));
}

function hasImagesValue(value: unknown): boolean {
    if (value === true) return true;
    if (typeof value === "number") return Number.isFinite(value) && value > 0;
    if (Array.isArray(value)) return value.length > 0;
    return false;
}

function coerceState(state: unknown): Record<string, unknown> {
    return isRecord(state) ? state : {};
}

/**
 * Whether the composer may send for `state`
 * (`{ text, hasImages, busy, valid, isComposing? }`). False when busy,
 * composing, or explicitly invalid (`valid === false`; an omitted
 * `valid` counts as valid). Otherwise true when the text contains
 * non-whitespace or images are attached (`hasImages` boolean true,
 * positive count, or non-empty array). Non-string text counts as empty
 * (images alone can still send); a non-object state cannot send.
 */
export function composerCanSend(state: ComposerSendState): boolean {
    if (!isRecord(state)) return false;
    if (isTruthy(state.busy) || isTruthy(state.isComposing)) return false;
    if (state.valid === false) return false;
    const text = typeof state.text === "string" ? state.text : "";
    return text.trim().length > 0 || hasImagesValue(state.hasImages);
}

/**
 * Footer hint decision for `state` (same record shape as
 * composerCanSend). While composing, returns
 * `{ code: "composing", text: "", visible: false }`; while busy,
 * `{ code: "busy", text: "", visible: false }` (composing wins when
 * both apply). Otherwise returns the Enter-to-send hint
 * `{ code: "enter-to-send", text: COMPOSER_HINT_TEXT, visible: true }`.
 * Visibility does not depend on text, images, or validity, and a
 * non-object state is treated as idle.
 */
export function composerHint(state: ComposerSendState): ComposerHint {
    const record = coerceState(state);
    if (isTruthy(record.isComposing)) return { code: "composing", text: "", visible: false };
    if (isTruthy(record.busy)) return { code: "busy", text: "", visible: false };
    return { code: "enter-to-send", text: COMPOSER_HINT_TEXT, visible: true };
}
