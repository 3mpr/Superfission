/**
 * Sticky-bottom transcript scrolling: chat panes should follow new
 * messages only while the reader is already at (or near) the bottom, and
 * leave the scroll position alone once the reader has scrolled up to
 * read history. Pure and deterministic: no DOM, storage, or imports —
 * callers pass plain `{ scrollTop, scrollHeight, clientHeight }`
 * metrics snapshots and apply the returned `scrollTop` themselves.
 *
 * Decisions where the shape left room:
 * - Default near-bottom threshold is 64px (`NEAR_BOTTOM_THRESHOLD_PX`).
 * - Junk metrics count as near-bottom: a non-object snapshot, or any of
 *   scrollTop/scrollHeight/clientHeight missing, non-numeric, or
 *   non-finite — or a negative scrollHeight, or a zero/negative
 *   clientHeight — returns true from `isNearBottom`. Rationale: with no
 *   trustworthy evidence the reader scrolled away, sticking to the
 *   newest message is the safe chat default (fresh panes, hidden
 *   elements, and pre-layout snapshots all start stuck). A negative
 *   scrollTop (overscroll) is clamped to 0 instead.
 * - An invalid threshold (non-finite or negative) falls back to 64px;
 *   threshold 0 means exactly at the bottom.
 * - `nextScrollTopOnAppend` sticks by returning the largest valid
 *   scrollTop, `max(0, scrollHeight - clientHeight)` — assigning that in
 *   the DOM lands exactly at the bottom (assigning raw scrollHeight
 *   would merely clamp to the same thing). When not sticking it keeps
 *   the previous scrollTop, clamped to [0, maxScrollTop]; only a literal
 *   `wasNearBottom: true` sticks.
 * - `shouldAutoScrollAfterAppend` decides from the *before* snapshot
 *   only; the `after` snapshot is accepted for call-site symmetry and
 *   does not change the decision (sticking when content did not grow is
 *   harmless).
 */

export const NEAR_BOTTOM_THRESHOLD_PX = 64;

/** Plain scroll metrics snapshot; every field is tolerated defensively. */
export interface ScrollMetrics {
    scrollTop?: unknown;
    scrollHeight?: unknown;
    clientHeight?: unknown;
}

export type ChatScrollMetrics = ScrollMetrics;

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function resolveThreshold(thresholdPx?: number): number {
    const num = finiteNumber(thresholdPx);
    return num !== null && num >= 0 ? num : NEAR_BOTTOM_THRESHOLD_PX;
}

/**
 * Distance in px from the bottom edge:
 * `scrollHeight - clientHeight - scrollTop` (scrollTop clamped to >= 0,
 * result floored at 0). Junk metrics — non-object snapshot, or any
 * field missing/non-numeric/non-finite, negative scrollHeight, or
 * zero/negative clientHeight — yield 0, matching the near-bottom
 * treatment in `isNearBottom`.
 */
export function distanceFromBottom(metrics: ScrollMetrics): number {
    if (!isRecord(metrics)) return 0;
    const scrollTop = finiteNumber(metrics.scrollTop);
    const scrollHeight = finiteNumber(metrics.scrollHeight);
    const clientHeight = finiteNumber(metrics.clientHeight);
    if (scrollTop === null || scrollHeight === null || clientHeight === null) return 0;
    if (scrollHeight < 0 || clientHeight <= 0) return 0;
    return Math.max(0, scrollHeight - clientHeight - Math.max(0, scrollTop));
}

/**
 * True when the snapshot is within `thresholdPx` of the bottom
 * (default 64px). Content that fits without scrolling is near-bottom.
 * Junk metrics count as near-bottom — see the module header — so a
 * fresh or unmeasurable pane sticks to the newest message.
 */
export function isNearBottom(metrics: ScrollMetrics, thresholdPx?: number): boolean {
    if (!isRecord(metrics)) return true;
    const scrollTop = finiteNumber(metrics.scrollTop);
    const scrollHeight = finiteNumber(metrics.scrollHeight);
    const clientHeight = finiteNumber(metrics.clientHeight);
    if (scrollTop === null || scrollHeight === null || clientHeight === null) return true;
    if (scrollHeight < 0 || clientHeight <= 0) return true;
    const distance = scrollHeight - clientHeight - Math.max(0, scrollTop);
    return distance <= resolveThreshold(thresholdPx);
}

/**
 * Alias of `isNearBottom` (same default threshold). Pass threshold 0
 * for an exact at-bottom check.
 */
export function isScrollAtBottom(metrics: ScrollMetrics, thresholdPx?: number): boolean {
    return isNearBottom(metrics, thresholdPx);
}

/**
 * Whether an append should auto-scroll, decided from the *before*
 * snapshot (captured before the new message was added): true when the
 * reader was near the bottom then. The optional `after` snapshot is
 * accepted for call-site symmetry and does not affect the decision.
 */
export function shouldAutoScrollAfterAppend(
    before: ScrollMetrics,
    after?: ScrollMetrics,
    thresholdPx?: number
): boolean {
    void after;
    return isNearBottom(before, thresholdPx);
}

/**
 * The `scrollTop` to apply after an append, given the *after* metrics
 * and whether the reader was near the bottom before it. Sticking
 * returns the largest valid scrollTop,
 * `max(0, scrollHeight - clientHeight)` (0 when metrics are junk);
 * otherwise the previous scrollTop is preserved, clamped to
 * [0, maxScrollTop], with junk scrollTop becoming 0. Only a literal
 * `wasNearBottom === true` sticks.
 */
export function nextScrollTopOnAppend(metrics: ScrollMetrics, wasNearBottom: boolean): number {
    const record: Record<string, unknown> = isRecord(metrics) ? metrics : {};
    const scrollHeightValue = finiteNumber(record.scrollHeight);
    const clientHeightValue = finiteNumber(record.clientHeight);
    const scrollHeight = scrollHeightValue !== null && scrollHeightValue >= 0 ? scrollHeightValue : 0;
    const clientHeight = clientHeightValue !== null && clientHeightValue > 0 ? clientHeightValue : 0;
    const maxScrollTop = Math.max(0, scrollHeight - clientHeight);
    if (wasNearBottom === true) return maxScrollTop;
    const scrollTopValue = finiteNumber(record.scrollTop);
    const scrollTop = scrollTopValue !== null && scrollTopValue > 0 ? scrollTopValue : 0;
    return Math.min(scrollTop, maxScrollTop);
}
