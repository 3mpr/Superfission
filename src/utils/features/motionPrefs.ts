/**
 * Motion/animation preferences: whether movement is reduced, how fast
 * animations run, which easing curve they use, and whether decorative
 * animated backgrounds may run keyframe loops at all. Pure and
 * deterministic: no DOM, storage, or imports. The system-level
 * `prefers-reduced-motion` value is injected by the caller
 * (`resolveReduceMotion` takes it as a parameter), so nothing here reads
 * the environment and every result is a function of its arguments.
 *
 * Defaults are deliberately calm: follow the system (`auto`), normal
 * speed (1x), the neutral `standard` easing, and animated backgrounds on
 * but gated — reduced motion or a disabled background always wins (see
 * `motionKeyframePolicy`), so the default never animates for a
 * reduced-motion user.
 *
 * Scaling math (speed -> duration):
 * - `speedMultiplier` is clamped to 0.5..2 (default 1). Higher means
 *   faster animations, which means *shorter* durations:
 *   `scaled = baseMs / speedMultiplier`, so speed 2 halves a duration
 *   and speed 0.5 doubles it. The result is rounded to two decimals.
 * - Effective reduced motion overrides the math entirely: the scaled
 *   duration collapses to the 0.01ms token (the same near-zero value the
 *   global stylesheet already uses to kill transitions) and
 *   `--sf-motion-enabled` flips to `0`.
 * - The CSS duration token is always derived from the 160ms base
 *   (`BASE_MOTION_DURATION_MS`) at the configured speed.
 *
 * Decisions where the shape left room:
 * - Alias input fields are accepted on parse (canonical field wins when
 *   several are present): `speed`/`motionSpeed` for `speedMultiplier`,
 *   `easing`/`preset` for `easingPreset`, and `animatedBackground` for
 *   `enableAnimatedBackground`. Serialized output always uses the
 *   canonical field names and strips unknown fields.
 * - `reduceMotion` accepts the canonical strings (trimmed,
 *   case-insensitive) plus booleans (`true` -> "on", `false` -> "off");
 *   anything else repairs to "auto". The easing preset is likewise
 *   trimmed/lowercased and repairs to "standard".
 * - Speed accepts numbers only (numeric strings do not count); NaN and
 *   non-numbers fall back to 1, while +/-Infinity clamp to the range
 *   ends. `enableAnimatedBackground` accepts strict booleans only and
 *   defaults to true.
 * - `--sf-motion-enabled` reflects effective reduced motion only; the
 *   animated-background gate is applied by `motionKeyframePolicy`, not
 *   by this flag, so general transitions and background engines can be
 *   reasoned about independently.
 * - An invalid base duration (non-finite or negative) scales to 0;
 *   reduced motion still returns the 0.01ms token for any valid base.
 */

export const MIN_MOTION_SPEED = 0.5;
export const MAX_MOTION_SPEED = 2;
export const DEFAULT_MOTION_SPEED = 1;
export const BASE_MOTION_DURATION_MS = 160;
export const REDUCED_MOTION_DURATION_MS = 0.01;

export type ReduceMotionPreference = "auto" | "on" | "off";

/** Alias for ReduceMotionPreference. */
export type ReduceMotionSetting = ReduceMotionPreference;

export type MotionEasingPreset = "standard" | "gentle" | "snappy";

export type MotionKeyframePolicy = "animate" | "static";

export interface MotionPrefs {
    reduceMotion: ReduceMotionPreference;
    speedMultiplier: number;
    easingPreset: MotionEasingPreset;
    enableAnimatedBackground: boolean;
}

/**
 * Easing curves per preset. `standard` is the balanced Material emphasis
 * curve; `gentle` is a soft symmetric ease (calmest); `snappy` is the
 * strong ease-out already used across the app (`0.22, 1, 0.36, 1`).
 */
export const EASING_PRESETS: Readonly<Record<MotionEasingPreset, string>> = Object.freeze({
    standard: "cubic-bezier(0.4, 0, 0.2, 1)",
    gentle: "cubic-bezier(0.25, 0.1, 0.25, 1)",
    snappy: "cubic-bezier(0.22, 1, 0.36, 1)",
});

export const DEFAULT_MOTION_PREFS: MotionPrefs = Object.freeze({
    reduceMotion: "auto",
    speedMultiplier: DEFAULT_MOTION_SPEED,
    easingPreset: "standard",
    enableAnimatedBackground: true,
});

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function round2(value: number): number {
    const rounded = Math.round(value * 100) / 100;
    return rounded === 0 ? 0 : rounded;
}

/** First present (not `undefined`) field among `keys`, canonical first. */
function firstPresent(record: Record<string, unknown>, keys: string[]): unknown {
    for (const key of keys) {
        if (record[key] !== undefined) return record[key];
    }
    return undefined;
}

/**
 * Clamp a speed multiplier to 0.5..2. Numbers clamp (`Infinity` -> 2,
 * `-Infinity` -> 0.5); NaN and non-numbers fall back to the default 1.
 */
export function clampMotionSpeed(value: unknown): number {
    if (typeof value !== "number" || Number.isNaN(value)) return DEFAULT_MOTION_SPEED;
    return Math.min(MAX_MOTION_SPEED, Math.max(MIN_MOTION_SPEED, value));
}

function sanitizeReduceMotion(value: unknown): ReduceMotionPreference {
    if (value === true) return "on";
    if (value === false) return "off";
    if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (normalized === "auto" || normalized === "on" || normalized === "off") return normalized;
    }
    return DEFAULT_MOTION_PREFS.reduceMotion;
}

function sanitizeEasingPreset(value: unknown): MotionEasingPreset {
    if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (normalized === "standard" || normalized === "gentle" || normalized === "snappy") {
            return normalized;
        }
    }
    return DEFAULT_MOTION_PREFS.easingPreset;
}

/** The cubic-bezier curve for a preset; unknown presets repair to `standard`. */
export function easingCurveForPreset(preset: unknown): string {
    return EASING_PRESETS[sanitizeEasingPreset(preset)];
}

/**
 * Sanitize untrusted data into motion preferences. Accepts an
 * already-parsed value or a JSON string (see serializeMotionPrefs).
 * Bogus, non-object, or unparseable input yields the defaults; each
 * field is repaired independently (see the module decisions), unknown
 * fields are stripped, and a fresh object is returned on every call.
 */
export function parseMotionPrefs(raw: unknown): MotionPrefs {
    let value: unknown = raw;
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return { ...DEFAULT_MOTION_PREFS };
        }
    }
    if (!isRecord(value)) return { ...DEFAULT_MOTION_PREFS };
    const enableAnimatedBackground = firstPresent(value, [
        "enableAnimatedBackground",
        "animatedBackground",
    ]);
    return {
        reduceMotion: sanitizeReduceMotion(value.reduceMotion),
        speedMultiplier: clampMotionSpeed(
            firstPresent(value, ["speedMultiplier", "speed", "motionSpeed"])
        ),
        easingPreset: sanitizeEasingPreset(
            firstPresent(value, ["easingPreset", "easing", "preset"])
        ),
        enableAnimatedBackground:
            typeof enableAnimatedBackground === "boolean"
                ? enableAnimatedBackground
                : DEFAULT_MOTION_PREFS.enableAnimatedBackground,
    };
}

/** Alias for parseMotionPrefs. */
export const sanitizeMotionPrefs = parseMotionPrefs;

/** Serialize by sanitizing first, so storage never holds unsanitized data. */
export function serializeMotionPrefs(prefs: Partial<MotionPrefs> | null | undefined): string {
    return JSON.stringify(parseMotionPrefs(prefs));
}

/**
 * Resolve the effective reduced-motion decision: "on" always reduces,
 * "off" never does, and "auto" follows the injected system value (only a
 * literal `true` counts). Bogus prefs repair to the "auto" default.
 * Pure: the caller reads `prefers-reduced-motion` and passes it in.
 */
export function resolveReduceMotion(
    prefs: Partial<MotionPrefs> | null | undefined,
    systemPrefersReduced: boolean
): boolean {
    const { reduceMotion } = parseMotionPrefs(prefs);
    if (reduceMotion === "on") return true;
    if (reduceMotion === "off") return false;
    return systemPrefersReduced === true;
}

/**
 * Scale a base duration by the configured speed:
 * `round2(baseMs / clampedSpeed)` — faster (higher speed) is shorter,
 * so speed 2 halves and speed 0.5 doubles; durations are therefore
 * non-increasing as speed grows. Effective reduced motion collapses any
 * valid base to the 0.01ms token regardless of speed. A non-finite or
 * negative base yields 0. The prefs argument is sanitized first, so
 * hand-built partials (including alias fields) behave like parsed ones.
 */
export function scaledDurationMs(
    baseMs: number,
    prefs: Partial<MotionPrefs> | null | undefined,
    effectiveReduced: boolean
): number {
    if (typeof baseMs !== "number" || !Number.isFinite(baseMs) || baseMs < 0) return 0;
    if (effectiveReduced === true) return REDUCED_MOTION_DURATION_MS;
    return round2(baseMs / parseMotionPrefs(prefs).speedMultiplier);
}

function formatMs(ms: number): string {
    return `${round2(ms)}ms`;
}

/**
 * CSS custom properties for the current prefs. `--sf-motion-duration` is
 * the 160ms base scaled by speed (0.01ms when effectively reduced),
 * `--sf-motion-enabled` is `0` exactly when reduced, `--sf-motion-speed`
 * echoes the clamped multiplier (informational; unchanged when reduced),
 * and the `--sf-easing-*` tokens carry every preset curve with
 * `--sf-easing` selecting the configured one. Easing tokens are emitted
 * even when reduced — the near-zero duration and the enabled flag are
 * what suppress movement.
 */
export function motionPrefsToCssVars(
    prefs: Partial<MotionPrefs> | null | undefined,
    effectiveReduced?: boolean
): Record<string, string> {
    const clean = parseMotionPrefs(prefs);
    const reduced = effectiveReduced === true;
    return {
        "--sf-motion-duration": formatMs(
            scaledDurationMs(BASE_MOTION_DURATION_MS, clean, reduced)
        ),
        "--sf-motion-enabled": reduced ? "0" : "1",
        "--sf-motion-speed": String(clean.speedMultiplier),
        "--sf-easing": EASING_PRESETS[clean.easingPreset],
        "--sf-easing-standard": EASING_PRESETS.standard,
        "--sf-easing-gentle": EASING_PRESETS.gentle,
        "--sf-easing-snappy": EASING_PRESETS.snappy,
    };
}

/**
 * Whether a background engine may run keyframe animation: "static" when
 * effectively reduced or the animated-background gate is off, otherwise
 * "animate". Background engines should render a still frame instead of
 * looping whenever this returns "static".
 */
export function motionKeyframePolicy(
    prefs: Partial<MotionPrefs> | null | undefined,
    effectiveReduced?: boolean
): MotionKeyframePolicy {
    const clean = parseMotionPrefs(prefs);
    if (effectiveReduced === true || !clean.enableAnimatedBackground) return "static";
    return "animate";
}
