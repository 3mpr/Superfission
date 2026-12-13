import assert from "node:assert/strict";
import test from "node:test";
import {
    NEAR_BOTTOM_THRESHOLD_PX,
    distanceFromBottom,
    isNearBottom,
    isScrollAtBottom,
    nextScrollTopOnAppend,
    shouldAutoScrollAfterAppend,
} from "./chatScroll.ts";

// scrollHeight 2000, clientHeight 1000 => max scrollTop 1000.
const at = (scrollTop) => ({ scrollTop, scrollHeight: 2000, clientHeight: 1000 });

test("default threshold is 64px", () => {
    assert.equal(NEAR_BOTTOM_THRESHOLD_PX, 64);
});

test("isNearBottom: at, within, and beyond the default threshold", () => {
    assert.equal(isNearBottom(at(1000)), true);
    assert.equal(isNearBottom(at(950)), true);
    assert.equal(isNearBottom(at(936)), true, "exactly 64px away is near");
    assert.equal(isNearBottom(at(935)), false, "65px away is far");
    assert.equal(isNearBottom(at(0)), false);
    // Content that fits without scrolling is always near-bottom.
    assert.equal(isNearBottom({ scrollTop: 0, scrollHeight: 500, clientHeight: 1000 }), true);
    assert.equal(isNearBottom({ scrollTop: 0, scrollHeight: 1000, clientHeight: 1000 }), true);
});

test("isNearBottom: custom and zero thresholds, junk threshold falls back to 64", () => {
    assert.equal(isNearBottom(at(850), 200), true);
    assert.equal(isNearBottom(at(850)), false);
    assert.equal(isNearBottom(at(1000), 0), true);
    assert.equal(isNearBottom(at(999), 0), false);
    for (const bad of [-5, NaN, Infinity, "64", null]) {
        assert.equal(isNearBottom(at(936), bad), true, String(bad));
        assert.equal(isNearBottom(at(935), bad), false, String(bad));
    }
});

test("isNearBottom: junk metrics count as near-bottom (missing pane sticks)", () => {
    for (const junk of [
        null,
        undefined,
        {},
        [],
        "scroll",
        { scrollTop: "900", scrollHeight: 2000, clientHeight: 1000 },
        { scrollTop: NaN, scrollHeight: 2000, clientHeight: 1000 },
        { scrollTop: 0, scrollHeight: Infinity, clientHeight: 1000 },
        { scrollTop: 0, scrollHeight: -1, clientHeight: 1000 },
        { scrollTop: 0, scrollHeight: 2000, clientHeight: 0 },
        { scrollTop: 0, scrollHeight: 2000, clientHeight: -10 },
        { scrollTop: 0, scrollHeight: 2000 },
    ]) {
        assert.equal(isNearBottom(junk), true, JSON.stringify(junk));
    }
});

test("isNearBottom: negative scrollTop clamps to 0 (overscroll)", () => {
    assert.equal(isNearBottom({ scrollTop: -50, scrollHeight: 800, clientHeight: 1000 }), true);
    assert.equal(isNearBottom({ scrollTop: -50, scrollHeight: 2000, clientHeight: 1000 }), false);
});

test("distanceFromBottom: bottom, offset, fits, junk, and clamp", () => {
    assert.equal(distanceFromBottom(at(1000)), 0);
    assert.equal(distanceFromBottom(at(900)), 100);
    assert.equal(distanceFromBottom({ scrollTop: 0, scrollHeight: 500, clientHeight: 1000 }), 0);
    assert.equal(distanceFromBottom({ scrollTop: -50, scrollHeight: 2000, clientHeight: 1000 }), 1000);
    for (const junk of [null, undefined, {}, { scrollTop: NaN, scrollHeight: 2000, clientHeight: 1000 }]) {
        assert.equal(distanceFromBottom(junk), 0, String(junk));
    }
});

test("isScrollAtBottom aliases isNearBottom, exact with threshold 0", () => {
    assert.equal(isScrollAtBottom(at(950)), true);
    assert.equal(isScrollAtBottom(at(0)), false);
    assert.equal(isScrollAtBottom(at(1000), 0), true);
    assert.equal(isScrollAtBottom(at(999), 0), false);
    assert.equal(isScrollAtBottom(null), true);
});

test("shouldAutoScrollAfterAppend decides from the before snapshot only", () => {
    const beforeNear = at(1000);
    const beforeFar = at(0);
    const afterGrown = { scrollTop: 0, scrollHeight: 2600, clientHeight: 1000 };
    assert.equal(shouldAutoScrollAfterAppend(beforeNear, afterGrown), true);
    assert.equal(shouldAutoScrollAfterAppend(beforeFar, afterGrown), false);
    assert.equal(shouldAutoScrollAfterAppend(beforeNear), true);
    assert.equal(shouldAutoScrollAfterAppend(beforeFar), false);
    // Junk before-snapshot sticks, matching isNearBottom.
    assert.equal(shouldAutoScrollAfterAppend(null, afterGrown), true);
    // Custom threshold applies to the before snapshot.
    assert.equal(shouldAutoScrollAfterAppend(at(850), afterGrown, 200), true);
    assert.equal(shouldAutoScrollAfterAppend(at(850), afterGrown), false);
});

test("nextScrollTopOnAppend sticks to the largest valid scrollTop when near", () => {
    // scrollHeight - clientHeight (assigning raw scrollHeight would clamp to this).
    assert.equal(nextScrollTopOnAppend({ scrollTop: 900, scrollHeight: 3000, clientHeight: 1000 }, true), 2000);
    assert.equal(nextScrollTopOnAppend(at(1000), true), 1000);
    assert.equal(nextScrollTopOnAppend({ scrollTop: 0, scrollHeight: 500, clientHeight: 1000 }, true), 0);
    // Junk metrics stick to 0; junk clientHeight counts as 0.
    assert.equal(nextScrollTopOnAppend({}, true), 0);
    assert.equal(nextScrollTopOnAppend(null, true), 0);
    assert.equal(nextScrollTopOnAppend({ scrollTop: 0, scrollHeight: 2000, clientHeight: "x" }, true), 2000);
});

test("nextScrollTopOnAppend preserves position when the reader scrolled up", () => {
    assert.equal(nextScrollTopOnAppend({ scrollTop: 900, scrollHeight: 3000, clientHeight: 1000 }, false), 900);
    assert.equal(nextScrollTopOnAppend(at(0), false), 0);
    // Preserved position clamps to the new maximum if content shrank.
    assert.equal(nextScrollTopOnAppend({ scrollTop: 2500, scrollHeight: 2000, clientHeight: 1000 }, false), 1000);
    // Junk/negative scrollTop becomes 0; only literal true sticks.
    assert.equal(nextScrollTopOnAppend({ scrollTop: "x", scrollHeight: 2000, clientHeight: 1000 }, false), 0);
    assert.equal(nextScrollTopOnAppend({ scrollTop: -20, scrollHeight: 2000, clientHeight: 1000 }, false), 0);
    assert.equal(nextScrollTopOnAppend(at(900), 1), 900);
    assert.equal(nextScrollTopOnAppend(at(900), "yes"), 900);
});
