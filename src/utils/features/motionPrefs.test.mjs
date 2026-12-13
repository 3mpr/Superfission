import assert from "node:assert/strict";
import test from "node:test";
import {
    BASE_MOTION_DURATION_MS,
    DEFAULT_MOTION_PREFS,
    EASING_PRESETS,
    MAX_MOTION_SPEED,
    MIN_MOTION_SPEED,
    REDUCED_MOTION_DURATION_MS,
    clampMotionSpeed,
    easingCurveForPreset,
    motionKeyframePolicy,
    motionPrefsToCssVars,
    parseMotionPrefs,
    resolveReduceMotion,
    scaledDurationMs,
    serializeMotionPrefs,
} from "./motionPrefs.ts";

const DEFAULTS = {
    reduceMotion: "auto",
    speedMultiplier: 1,
    easingPreset: "standard",
    enableAnimatedBackground: true,
};

test("resolveReduceMotion: the full 3x2 matrix (auto follows system, on always, off never)", () => {
    const cases = [
        // [reduceMotion, systemPrefersReduced, expected]
        ["auto", true, true],
        ["auto", false, false],
        ["on", true, true],
        ["on", false, true],
        ["off", true, false],
        ["off", false, false],
    ];
    for (const [setting, system, expected] of cases) {
        assert.equal(
            resolveReduceMotion({ reduceMotion: setting }, system),
            expected,
            `${setting} / system=${system}`
        );
    }
    // Bogus prefs repair to "auto" and therefore follow the system.
    for (const bogus of [null, undefined, {}, { reduceMotion: "junk" }, "nope", 42]) {
        assert.equal(resolveReduceMotion(bogus, true), true, String(bogus));
        assert.equal(resolveReduceMotion(bogus, false), false, String(bogus));
    }
    // Only a literal true counts as a system preference.
    assert.equal(resolveReduceMotion({ reduceMotion: "auto" }, 1), false);
    assert.equal(resolveReduceMotion({ reduceMotion: "auto" }, undefined), false);
});

test("parseMotionPrefs defaults bogus input and returns a fresh object each call", () => {
    for (const raw of [null, undefined, 42, true, "not json", {}, [], { motion: 1 }]) {
        assert.deepEqual(parseMotionPrefs(raw), DEFAULTS, String(raw));
    }
    assert.deepEqual(DEFAULT_MOTION_PREFS, DEFAULTS);
    assert.ok(Object.isFrozen(DEFAULT_MOTION_PREFS));
    const parsed = parseMotionPrefs(null);
    assert.notEqual(parsed, DEFAULT_MOTION_PREFS);
    parsed.speedMultiplier = 2;
    assert.equal(DEFAULT_MOTION_PREFS.speedMultiplier, 1, "mutating a result never poisons the default");
    assert.deepEqual(
        parseMotionPrefs('{"reduceMotion":"on","speedMultiplier":1.5,"easingPreset":"gentle","enableAnimatedBackground":false}'),
        { reduceMotion: "on", speedMultiplier: 1.5, easingPreset: "gentle", enableAnimatedBackground: false },
        "JSON strings parse like objects"
    );
});

test("parseMotionPrefs clamps speed to 0.5..2 and repairs non-numbers to 1", () => {
    assert.equal(MIN_MOTION_SPEED, 0.5);
    assert.equal(MAX_MOTION_SPEED, 2);
    const cases = [
        [0.5, 0.5], [2, 2], [1, 1], [1.25, 1.25],
        [0.1, 0.5], [0, 0.5], [-3, 0.5], [-Infinity, 0.5],
        [9, 2], [Infinity, 2],
        [NaN, 1], ["1.5", 1], ["fast", 1], [null, 1], [true, 1], [undefined, 1],
    ];
    for (const [input, expected] of cases) {
        assert.equal(parseMotionPrefs({ speedMultiplier: input }).speedMultiplier, expected, String(input));
        assert.equal(clampMotionSpeed(input), expected, `clamp ${String(input)}`);
    }
    // Alias fields work; the canonical field wins when both are present.
    assert.equal(parseMotionPrefs({ speed: 0.75 }).speedMultiplier, 0.75);
    assert.equal(parseMotionPrefs({ motionSpeed: 1.75 }).speedMultiplier, 1.75);
    assert.equal(parseMotionPrefs({ speedMultiplier: 1.5, speed: 0.5 }).speedMultiplier, 1.5);
});

test("parseMotionPrefs repairs reduceMotion/easing/background independently and strips unknown fields", () => {
    assert.equal(parseMotionPrefs({ reduceMotion: " ON " }).reduceMotion, "on");
    assert.equal(parseMotionPrefs({ reduceMotion: "Off" }).reduceMotion, "off");
    assert.equal(parseMotionPrefs({ reduceMotion: true }).reduceMotion, "on");
    assert.equal(parseMotionPrefs({ reduceMotion: false }).reduceMotion, "off");
    assert.equal(parseMotionPrefs({ reduceMotion: "sometimes" }).reduceMotion, "auto");
    assert.equal(parseMotionPrefs({ reduceMotion: 1 }).reduceMotion, "auto");

    assert.equal(parseMotionPrefs({ easingPreset: " GENTLE " }).easingPreset, "gentle");
    assert.equal(parseMotionPrefs({ easingPreset: "snappy" }).easingPreset, "snappy");
    assert.equal(parseMotionPrefs({ easing: "snappy" }).easingPreset, "snappy", "alias field");
    assert.equal(parseMotionPrefs({ preset: "gentle" }).easingPreset, "gentle", "alias field");
    assert.equal(parseMotionPrefs({ easingPreset: "bounce" }).easingPreset, "standard");

    assert.equal(parseMotionPrefs({ enableAnimatedBackground: false }).enableAnimatedBackground, false);
    assert.equal(parseMotionPrefs({ animatedBackground: false }).enableAnimatedBackground, false, "alias field");
    assert.equal(parseMotionPrefs({ enableAnimatedBackground: "false" }).enableAnimatedBackground, true, "strict boolean only");
    assert.equal(parseMotionPrefs({ enableAnimatedBackground: 0 }).enableAnimatedBackground, true, "strict boolean only");

    const cleaned = parseMotionPrefs({ speedMultiplier: 1.5, evil: "<script>", extra: [1, 2] });
    assert.deepEqual(Object.keys(cleaned).sort(), [
        "easingPreset",
        "enableAnimatedBackground",
        "reduceMotion",
        "speedMultiplier",
    ]);
    assert.deepEqual(cleaned, { ...DEFAULTS, speedMultiplier: 1.5 });
});

test("easing presets are distinct cubic-bezier curves and easingCurveForPreset repairs unknowns", () => {
    const curves = Object.values(EASING_PRESETS);
    assert.equal(new Set(curves).size, 3, "every preset curve is distinct");
    for (const curve of curves) {
        assert.match(curve, /^cubic-bezier\([^)]+\)$/, curve);
    }
    assert.equal(easingCurveForPreset("gentle"), EASING_PRESETS.gentle);
    assert.equal(easingCurveForPreset("Snappy"), EASING_PRESETS.snappy);
    assert.equal(easingCurveForPreset("nope"), EASING_PRESETS.standard);
    assert.equal(easingCurveForPreset(undefined), EASING_PRESETS.standard);
});

test("scaledDurationMs divides by clamped speed: faster is shorter, monotonically", () => {
    assert.equal(BASE_MOTION_DURATION_MS, 160);
    assert.equal(REDUCED_MOTION_DURATION_MS, 0.01);
    assert.equal(scaledDurationMs(160, { speedMultiplier: 1 }, false), 160);
    assert.equal(scaledDurationMs(160, { speedMultiplier: 2 }, false), 80, "2x halves the duration");
    assert.equal(scaledDurationMs(160, { speedMultiplier: 0.5 }, false), 320, "0.5x doubles the duration");
    assert.equal(scaledDurationMs(160, { speedMultiplier: 1.5 }, false), 106.67);
    assert.equal(scaledDurationMs(100, null, false), 100, "bogus prefs use the default speed");

    const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
    const durations = speeds.map((speed) => scaledDurationMs(160, { speedMultiplier: speed }, false));
    for (let i = 1; i < durations.length; i++) {
        assert.ok(
            durations[i] < durations[i - 1],
            `speed ${speeds[i]} (${durations[i]}ms) must be shorter than speed ${speeds[i - 1]} (${durations[i - 1]}ms)`
        );
    }

    // Out-of-range speeds in hand-built prefs clamp before scaling.
    assert.equal(scaledDurationMs(160, { speedMultiplier: 99 }, false), 80);
    assert.equal(scaledDurationMs(160, { speedMultiplier: 0.01 }, false), 320);
    assert.equal(scaledDurationMs(160, { speed: 2 }, false), 80, "alias field honored");
});

test("scaledDurationMs: reduced motion collapses to the 0.01ms token; invalid bases yield 0", () => {
    for (const speed of [0.5, 1, 2]) {
        assert.equal(
            scaledDurationMs(160, { speedMultiplier: speed }, true),
            REDUCED_MOTION_DURATION_MS,
            `reduced overrides speed ${speed}`
        );
    }
    assert.equal(scaledDurationMs(0, null, false), 0);
    assert.equal(scaledDurationMs(0, null, true), REDUCED_MOTION_DURATION_MS);
    for (const bad of [NaN, Infinity, -Infinity, -5, "160", null, undefined]) {
        assert.equal(scaledDurationMs(bad, null, false), 0, String(bad));
    }
});

test("motionPrefsToCssVars emits the scaled duration, enabled flag, and easing tokens", () => {
    const base = motionPrefsToCssVars(null, false);
    assert.equal(base["--sf-motion-duration"], "160ms");
    assert.equal(base["--sf-motion-enabled"], "1");
    assert.equal(base["--sf-motion-speed"], "1");
    assert.equal(base["--sf-easing"], EASING_PRESETS.standard);
    assert.equal(base["--sf-easing-standard"], EASING_PRESETS.standard);
    assert.equal(base["--sf-easing-gentle"], EASING_PRESETS.gentle);
    assert.equal(base["--sf-easing-snappy"], EASING_PRESETS.snappy);

    assert.equal(
        motionPrefsToCssVars({ speedMultiplier: 2 }, false)["--sf-motion-duration"],
        "80ms",
        "speed up = shorter"
    );
    assert.equal(
        motionPrefsToCssVars({ speedMultiplier: 0.5 }, false)["--sf-motion-duration"],
        "320ms",
        "speed down = longer"
    );
    assert.equal(
        motionPrefsToCssVars({ speedMultiplier: 1.5 }, false)["--sf-motion-duration"],
        "106.67ms"
    );
    assert.equal(
        motionPrefsToCssVars({ easingPreset: "gentle" }, false)["--sf-easing"],
        EASING_PRESETS.gentle,
        "selected preset drives --sf-easing"
    );
    assert.equal(
        motionPrefsToCssVars({ easingPreset: "bogus" }, false)["--sf-easing"],
        EASING_PRESETS.standard,
        "bogus preset repairs to standard"
    );
});

test("motionPrefsToCssVars: effective reduced motion emits 0.01ms and --sf-motion-enabled: 0", () => {
    for (const prefs of [null, { speedMultiplier: 2 }, { speedMultiplier: 0.5, easingPreset: "snappy" }]) {
        const vars = motionPrefsToCssVars(prefs, true);
        assert.equal(vars["--sf-motion-duration"], "0.01ms");
        assert.equal(vars["--sf-motion-enabled"], "0");
        assert.match(vars["--sf-easing-snappy"], /^cubic-bezier\(/, "preset tokens still emitted");
    }
    // The background gate alone does not flip the general motion flag.
    const gated = motionPrefsToCssVars({ enableAnimatedBackground: false }, false);
    assert.equal(gated["--sf-motion-enabled"], "1");
    assert.equal(gated["--sf-motion-duration"], "160ms");
    // Omitting effectiveReduced means not reduced.
    assert.equal(motionPrefsToCssVars(null)["--sf-motion-enabled"], "1");
});

test("motionKeyframePolicy: static when reduced or the background gate is off, else animate", () => {
    const cases = [
        // [prefs, effectiveReduced, expected]
        [{ enableAnimatedBackground: true }, false, "animate"],
        [{ enableAnimatedBackground: true }, true, "static"],
        [{ enableAnimatedBackground: false }, false, "static"],
        [{ enableAnimatedBackground: false }, true, "static"],
        [null, false, "animate", "defaults: gate on, not reduced"],
        [null, true, "static"],
        [{}, undefined, "animate", "omitted flag means not reduced"],
        [{ animatedBackground: false }, false, "static", "alias gate field"],
    ];
    for (const [prefs, reduced, expected, note] of cases) {
        assert.equal(motionKeyframePolicy(prefs, reduced), expected, note ?? JSON.stringify(prefs));
    }
});

test("serializeMotionPrefs/parseMotionPrefs round-trip is sanitized and idempotent", () => {
    const samples = [
        null,
        {},
        { reduceMotion: "on", speedMultiplier: 2, easingPreset: "snappy", enableAnimatedBackground: false },
        { reduceMotion: "off", speedMultiplier: 0.5, easingPreset: "gentle", enableAnimatedBackground: true },
        { speedMultiplier: 99, easingPreset: "bogus", evil: 1 },
    ];
    for (const sample of samples) {
        const text = serializeMotionPrefs(sample);
        assert.equal(typeof text, "string");
        assert.deepEqual(parseMotionPrefs(text), parseMotionPrefs(sample), JSON.stringify(sample));
        assert.equal(serializeMotionPrefs(parseMotionPrefs(text)), text, "re-serializing is stable");
    }
    assert.equal(serializeMotionPrefs(null), serializeMotionPrefs({ ...DEFAULTS }));
    // Serializing sanitizes first, so storage never holds unsanitized data.
    assert.deepEqual(parseMotionPrefs(serializeMotionPrefs({ speedMultiplier: 99, evil: 1 })), {
        ...DEFAULTS,
        speedMultiplier: 2,
    });
    assert.deepEqual(parseMotionPrefs(serializeMotionPrefs({ ...DEFAULTS })), DEFAULTS);
});
