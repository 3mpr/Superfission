/**
 * Animated backgrounds for the workspace/home surface: tasteful, muted,
 * slow-moving CSS presets (aurora, stars, mesh, grid drift, embers) plus
 * motionless basics (none, static gradient). Pure and deterministic: no
 * DOM, storage, or imports, and no unseeded randomness anywhere in the
 * output path. Star/ember fields come from a seeded generator
 * (`createSeededRandom`, mulberry32) fed by `settings.seed` or an explicit
 * seed override, so the same seed always renders the same field.
 *
 * Decisions where the shape left room:
 * - Colors are never hardcoded garish hues. Gradients reference the theme
 *   CSS variables `--sf-bg-a` / `--sf-bg-b` (fallbacks are muted slate
 *   tones), and optional caller/settings colors are validated against a
 *   small allowlist and emitted as overrides of those variables. Stars and
 *   embers use fixed muted dot alphas, optionally themed via `--sf-bg-dot`
 *   / `--sf-bg-ember`.
 * - Corrupt or unknown settings repair instead of failing: an unknown or
 *   missing kind becomes "none" (the safe default — a broken stored
 *   setting turns motion off rather than blanking or flashing the
 *   surface), unknown fields are stripped, and a missing/invalid id
 *   becomes "default". If `kind` is missing but `id` names a known preset
 *   (picker-style `{ id: "aurora" }` input), the kind is inferred from the
 *   id; a valid explicit kind always wins over that inference.
 * - `speed` is a multiplier clamped to 0..2 (default 1). Durations are a
 *   slow base per preset divided by speed (aurora 42s, mesh 36s,
 *   grid-drift 30s, stars 28s, embers 18s at speed 1). `speed: 0` is a
 *   request for no motion and yields the static fallback.
 * - `opacity` (0..1, default 0.85) is canonical; `dim` is its derived
 *   inverse (`dim = 1 - opacity`) kept in sync on output for UI sliders
 *   labelled "dim". On input, a numeric `dim` without a numeric `opacity`
 *   converts to `opacity = 1 - dim`; when both are present, opacity wins.
 * - Reduced motion is the caller's responsibility because this module
 *   must not touch `window`/`matchMedia`: pass
 *   `reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches`
 *   (or set `forceStatic`) and animated kinds degrade to a static
 *   gradient with no `@keyframes`. The same static rule is returned by
 *   `buildStaticAnimatedBackgroundCss` as an explicit variant.
 * - The emitted class rule sets only background/opacity/animation
 *   properties, so it is safe on a dedicated background layer. Apply it
 *   there (not on a content container): `opacity` dims the element itself.
 *   `kind: "none"` emits an empty string so callers can simply replace
 *   the previous style content with nothing.
 * - Numeric settings accept numbers only (numeric strings and other
 *   types fall back to defaults, mirroring notes/memorySaver sanitizers)
 *   and are quantized to 4 decimal places so serialization is stable.
 *   Seeds are floored and wrapped into unsigned 32-bit range.
 */

export const ANIMATED_BACKGROUND_CLASS_NAME = "sf-animated-background";
export const MAX_ANIMATED_BACKGROUND_ID_LENGTH = 64;
export const MAX_ANIMATED_BACKGROUND_COLOR_LENGTH = 64;

/** Speed multiplier range; 0 means "no motion" (static fallback). */
export const MIN_SPEED = 0;
export const MAX_SPEED = 2;
export const DEFAULT_SPEED = 1;

/** Opacity range; lower is dimmer. `dim` is the derived inverse 1 - opacity. */
export const MIN_OPACITY = 0;
export const MAX_OPACITY = 1;
export const DEFAULT_OPACITY = 0.85;
export const MIN_DIM = 0;
export const MAX_DIM = 1;
export const DEFAULT_DIM = 0.15;

/** Seeds wrap into unsigned 32-bit range; invalid seeds use DEFAULT_SEED. */
export const MAX_SEED = 4294967295;
export const DEFAULT_SEED = 20261212;

/** Field generation caps; counts beyond the cap are clamped, never honored. */
export const MAX_BACKGROUND_FIELD_DOTS = 80;
export const DEFAULT_STAR_COUNT = 48;
export const DEFAULT_EMBER_COUNT = 28;

export const ANIMATED_BACKGROUND_KINDS = Object.freeze([
    "none",
    "static-gradient",
    "aurora",
    "stars",
    "mesh",
    "grid-drift",
    "embers"
] as const);

export type AnimatedBackgroundKind = (typeof ANIMATED_BACKGROUND_KINDS)[number];

export interface AnimatedBackgroundSettings {
    /** Profile/settings id (validated; "default" when missing/invalid). */
    id: string;
    /** Preset kind; unknown/missing values repair to "none". */
    kind: AnimatedBackgroundKind;
    /** Motion speed multiplier, 0..2; 0 requests the static fallback. */
    speed: number;
    /** Layer opacity, 0..1 (canonical; lower is dimmer). */
    opacity: number;
    /** Derived inverse of opacity (1 - opacity), kept in sync for UI use. */
    dim: number;
    /** Unsigned 32-bit seed for star/ember fields. */
    seed: number;
    /** When literally true, always render the static (motionless) variant. */
    forceStatic: boolean;
    /** Optional validated color overriding `--sf-bg-a`; null = theme var. */
    colorA: string | null;
    /** Optional validated color overriding `--sf-bg-b`; null = theme var. */
    colorB: string | null;
}

export interface AnimatedBackgroundPreset {
    /** Picker id; identical to `kind` so either field can drive a picker. */
    id: AnimatedBackgroundKind;
    kind: AnimatedBackgroundKind;
    label: string;
    description: string;
    animated: boolean;
}

export interface AnimatedBackgroundDot {
    /** Horizontal position, percent of the layer width (0..100). */
    x: number;
    /** Vertical position, percent of the layer height (0..100). */
    y: number;
    /** Dot core radius in px. */
    size: number;
    /** Dot alpha, 0..1. */
    opacity: number;
    /** Individual cycle length in seconds (for DOM-dot consumers). */
    durationSeconds: number;
    /** Phase offset in seconds, within [0, durationSeconds). */
    delaySeconds: number;
}

/** Alias kept for consumers that prefer the shorter name. */
export type BackgroundDot = AnimatedBackgroundDot;

export interface AnimatedBackgroundCssOptions {
    /** Class name for the emitted rule; validated, default sf-animated-background. */
    className?: string;
    /**
     * Caller-detected prefers-reduced-motion state. Pass
     * `matchMedia("(prefers-reduced-motion: reduce)").matches`; true
     * yields the static fallback with no `@keyframes`.
     */
    reducedMotion?: boolean;
    /** Force the static fallback regardless of kind/speed. */
    forceStatic?: boolean;
    /** Validated color overriding `--sf-bg-a` (beats settings.colorA). */
    colorA?: string | null;
    /** Validated color overriding `--sf-bg-b` (beats settings.colorB). */
    colorB?: string | null;
    /** Alternate color spelling; direct colorA/colorB win over these. */
    colors?: {
        a?: string | null;
        b?: string | null;
        colorA?: string | null;
        colorB?: string | null;
    } | null;
    /** Seed override for star/ember fields (beats settings.seed). */
    seed?: number | string;
    /** Star/ember dot count override; clamped to 0..MAX_BACKGROUND_FIELD_DOTS. */
    dotCount?: number;
}

export const DEFAULT_ANIMATED_BACKGROUND_SETTINGS: AnimatedBackgroundSettings = Object.freeze({
    id: "default",
    kind: "none",
    speed: DEFAULT_SPEED,
    opacity: DEFAULT_OPACITY,
    dim: DEFAULT_DIM,
    seed: DEFAULT_SEED,
    forceStatic: false,
    colorA: null,
    colorB: null
});

/**
 * UI picker list, in display order: the two motionless basics first, then
 * the animated presets in spec order (aurora, stars, mesh, grid-drift,
 * embers). Frozen; each entry's `id` and `kind` are the same value.
 */
export const ANIMATED_BACKGROUND_PRESETS: readonly AnimatedBackgroundPreset[] = Object.freeze(
    [
        { id: "none", label: "None", description: "No background effect.", animated: false },
        {
            id: "static-gradient",
            label: "Static gradient",
            description: "A calm, motionless theme gradient.",
            animated: false
        },
        {
            id: "aurora",
            label: "Aurora",
            description: "Slow, soft curtains of muted theme color.",
            animated: true
        },
        {
            id: "stars",
            label: "Stars",
            description: "A still field of faint stars with a gentle drift.",
            animated: true
        },
        {
            id: "mesh",
            label: "Mesh",
            description: "Two soft color clouds slowly breathing over the gradient.",
            animated: true
        },
        {
            id: "grid-drift",
            label: "Grid drift",
            description: "A faint blueprint grid sliding almost imperceptibly.",
            animated: true
        },
        {
            id: "embers",
            label: "Embers",
            description: "A few muted amber motes floating slowly upward.",
            animated: true
        }
    ].map((preset) =>
        Object.freeze({
            ...preset,
            id: preset.id as AnimatedBackgroundKind,
            kind: preset.id as AnimatedBackgroundKind
        })
    )
);

// Theme-derived fallbacks: mixing the theme's own accent/text colors into
// the page background keeps the gradient clearly visible on every theme
// (the previous near-black slate pair was indistinguishable from
// --background-primary, which made every preset look blank).
const FALLBACK_COLOR_A =
    "color-mix(in srgb, var(--navbar-text-color, #7cc4ff) 42%, var(--background-primary, #14171f))";
const FALLBACK_COLOR_B =
    "color-mix(in srgb, var(--highlight-color, var(--navbar-link-hover-color, #38bdf8)) 40%, var(--background-primary, #14171f))";
const VAR_A = `var(--sf-bg-a, ${FALLBACK_COLOR_A})`;
const VAR_B = `var(--sf-bg-b, ${FALLBACK_COLOR_B})`;

const BASE_DURATION_SECONDS: Record<AnimatedBackgroundKind, number> = {
    none: 0,
    "static-gradient": 0,
    aurora: 42,
    stars: 28,
    mesh: 36,
    "grid-drift": 30,
    embers: 18
};

const SETTING_FIELDS = [
    "id",
    "kind",
    "speed",
    "opacity",
    "dim",
    "seed",
    "forceStatic",
    "colorA",
    "colorB"
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function roundTo(value: number, decimals: number): number {
    const factor = 10 ** decimals;
    const rounded = Math.round(value * factor) / factor;
    return Object.is(rounded, -0) ? 0 : rounded;
}

function formatNumber(value: number, decimals = 2): string {
    return String(roundTo(value, decimals));
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function clampToRange(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

/** Exact kind check (no case/whitespace repair; use parse for repairs). */
export function isAnimatedBackgroundKind(value: unknown): value is AnimatedBackgroundKind {
    return (
        typeof value === "string" &&
        (ANIMATED_BACKGROUND_KINDS as readonly string[]).includes(value)
    );
}

function sanitizeKind(value: unknown): AnimatedBackgroundKind | null {
    if (typeof value !== "string") return null;
    const normalized = value.trim().toLowerCase();
    return isAnimatedBackgroundKind(normalized) ? normalized : null;
}

/**
 * Validate a settings id: trimmed string, 1..64 chars, no whitespace or
 * control characters. Returns null when unusable so callers can fall back
 * (parse repairs to "default").
 */
export function sanitizeAnimatedBackgroundId(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const id = value.trim();
    if (!id || id.length > MAX_ANIMATED_BACKGROUND_ID_LENGTH) return null;
    if (/[\s\u0000-\u001f\u007f-\u009f]/.test(id)) return null;
    return id;
}

/** Clamp a speed multiplier to 0..2; non-finite/non-number input -> DEFAULT_SPEED. */
export function sanitizeSpeed(value: unknown): number {
    if (!isFiniteNumber(value)) return DEFAULT_SPEED;
    return roundTo(clampToRange(value, MIN_SPEED, MAX_SPEED), 4);
}

/** Clamp an opacity to 0..1; non-finite/non-number input -> DEFAULT_OPACITY. */
export function sanitizeOpacity(value: unknown): number {
    if (!isFiniteNumber(value)) return DEFAULT_OPACITY;
    return roundTo(clampToRange(value, MIN_OPACITY, MAX_OPACITY), 4);
}

/** Clamp a dim value to 0..1; non-finite/non-number input -> DEFAULT_DIM. */
export function sanitizeDim(value: unknown): number {
    if (!isFiniteNumber(value)) return DEFAULT_DIM;
    return roundTo(clampToRange(value, MIN_DIM, MAX_DIM), 4);
}

/**
 * Validate a seed for settings: finite numbers are floored and wrapped
 * into unsigned 32-bit range (so -1 -> 4294967295); anything else repairs
 * to DEFAULT_SEED. (Field generation additionally accepts string seeds,
 * hashed deterministically; see createSeededRandom.)
 */
export function sanitizeSeed(value: unknown): number {
    if (!isFiniteNumber(value)) return DEFAULT_SEED;
    const wrapped = Math.floor(value) % 4294967296;
    return wrapped < 0 ? wrapped + 4294967296 : wrapped;
}

/**
 * Validate a caller/settings color against a small allowlist: hex
 * (#rgb/#rgba/#rrggbb/#rrggbbaa), a bare alphabetic keyword (named colors,
 * transparent, currentColor), rgb()/rgba()/hsl()/hsla() with numeric
 * arguments only, or a bare var(--custom-property) reference. Anything
 * containing separators, braces, quotes, url(...), or other functions is
 * rejected (null), so a hostile stored value can never break out of the
 * emitted CSS rule. Valid hex/keywords are lowercased.
 */
export function sanitizeAnimatedBackgroundColor(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const color = value.trim();
    if (!color || color.length > MAX_ANIMATED_BACKGROUND_COLOR_LENGTH) return null;
    if (/[\u0000-\u001f\u007f-\u009f;{}<>\\"']/.test(color)) return null;
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) return color.toLowerCase();
    if (/^[a-z]+$/i.test(color)) return color.toLowerCase();
    const functional = /^(rgb|rgba|hsl|hsla)\(([\d\s.,%+\-/]+)\)$/i.exec(color);
    if (functional)
        return `${functional[1].toLowerCase()}(${functional[2].replace(/\s+/g, " ").trim()})`;
    if (/^var\(--[a-z0-9-]+\)$/i.test(color)) return color;
    return null;
}

/** Normalizing kind lookup for pickers: unknown input repairs to the "none" preset. */
export function getAnimatedBackgroundPreset(kind: unknown): AnimatedBackgroundPreset {
    const normalized = sanitizeKind(kind) ?? DEFAULT_ANIMATED_BACKGROUND_SETTINGS.kind;
    return (
        ANIMATED_BACKGROUND_PRESETS.find((preset) => preset.id === normalized) ??
        ANIMATED_BACKGROUND_PRESETS[0]
    );
}

function unwrapRecord(value: unknown): Record<string, unknown> {
    let current: unknown = value;
    if (typeof current === "string") {
        const shorthand = sanitizeKind(current);
        if (shorthand) return { id: shorthand, kind: shorthand };
        try {
            current = JSON.parse(current);
        } catch {
            return {};
        }
        if (typeof current === "string") {
            const parsedShorthand = sanitizeKind(current);
            return parsedShorthand ? { id: parsedShorthand, kind: parsedShorthand } : {};
        }
    }
    if (!isRecord(current)) return {};
    const hasDirectField = SETTING_FIELDS.some((field) =>
        Object.prototype.hasOwnProperty.call(current, field)
    );
    if (!hasDirectField) {
        for (const key of ["settings", "animatedBackground", "background"]) {
            const nested = (current as Record<string, unknown>)[key];
            if (isRecord(nested)) return nested;
        }
    }
    return current;
}

function toSettings(record: Record<string, unknown>): AnimatedBackgroundSettings {
    const id = sanitizeAnimatedBackgroundId(record.id) ?? DEFAULT_ANIMATED_BACKGROUND_SETTINGS.id;
    const kind =
        sanitizeKind(record.kind) ??
        sanitizeKind(record.id) ??
        DEFAULT_ANIMATED_BACKGROUND_SETTINGS.kind;
    const speed = sanitizeSpeed(record.speed);
    let opacity: number;
    if (isFiniteNumber(record.opacity)) {
        opacity = sanitizeOpacity(record.opacity);
    } else if (isFiniteNumber(record.dim)) {
        opacity = roundTo(1 - sanitizeDim(record.dim), 4);
    } else {
        opacity = DEFAULT_OPACITY;
    }
    const nestedColors = isRecord(record.colors) ? record.colors : {};
    const colorA = sanitizeAnimatedBackgroundColor(
        record.colorA ?? nestedColors.colorA ?? nestedColors.a
    );
    const colorB = sanitizeAnimatedBackgroundColor(
        record.colorB ?? nestedColors.colorB ?? nestedColors.b
    );
    return {
        id,
        kind,
        speed,
        opacity,
        dim: roundTo(1 - opacity, 4),
        seed: sanitizeSeed(record.seed),
        forceStatic: record.forceStatic === true,
        colorA,
        colorB
    };
}

/**
 * Sanitize untrusted data into complete settings. Accepts an object, a
 * JSON string (see serializeAnimatedBackgroundSettings), a bare kind
 * shorthand string ("aurora", case-insensitive), or a wrapper object with
 * a `settings`/`animatedBackground`/`background` record. Unknown fields
 * are stripped; unknown kinds repair to "none"; speed clamps to 0..2,
 * opacity/dim to 0..1 (dim converts to opacity only when opacity itself
 * is not a finite number); seeds wrap to unsigned 32-bit; only a literal
 * `forceStatic: true` enables static rendering; colors pass the allowlist
 * in sanitizeAnimatedBackgroundColor. Unparseable/non-object input yields
 * the defaults. Never mutates its input.
 */
export function parseAnimatedBackgroundSettings(raw: unknown): AnimatedBackgroundSettings {
    return toSettings(unwrapRecord(raw));
}

/** Alias for parseAnimatedBackgroundSettings, following sanitize* naming. */
export function sanitizeAnimatedBackgroundSettings(raw: unknown): AnimatedBackgroundSettings {
    return parseAnimatedBackgroundSettings(raw);
}

/** Serialize by sanitizing first, so storage never holds unsanitized data. */
export function serializeAnimatedBackgroundSettings(settings: unknown): string {
    return JSON.stringify(parseAnimatedBackgroundSettings(settings));
}

/**
 * Convenience constructor with the same sanitization as parse (so input
 * may be partial, JSON text, or a kind shorthand). Unlike entity modules
 * this never generates an id from a clock/random source: a missing or
 * invalid id repairs to "default" — pass `id` explicitly for named
 * profiles, keeping output deterministic.
 */
export function createAnimatedBackgroundSettings(input?: unknown): AnimatedBackgroundSettings {
    return parseAnimatedBackgroundSettings(input);
}

/**
 * Apply a patch to settings, sanitizing both sides and returning a new
 * object (inputs are never mutated). Only known fields are copied, and
 * only when present and not `undefined` in the patch. A patch carrying
 * `dim` without `opacity` converts via dim (the base opacity is dropped
 * first); a patch carrying `opacity` always wins over dim. A patch whose
 * `id` names a known preset and that has no `kind` also sets the kind
 * (picker-style selection). An unknown patched kind repairs to "none".
 */
export function updateAnimatedBackgroundSettings(
    current: unknown,
    patch: unknown
): AnimatedBackgroundSettings {
    const base = parseAnimatedBackgroundSettings(current);
    if (!isRecord(patch)) return { ...base };
    const merged: Record<string, unknown> = { ...base };
    for (const field of SETTING_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(patch, field) && patch[field] !== undefined) {
            merged[field] = patch[field];
        }
    }
    if (
        Object.prototype.hasOwnProperty.call(patch, "dim") &&
        !Object.prototype.hasOwnProperty.call(patch, "opacity")
    ) {
        delete merged.opacity;
    }
    const patchKind = sanitizeKind(patch.id);
    if (patchKind && !Object.prototype.hasOwnProperty.call(patch, "kind")) {
        merged.kind = patch.id;
    }
    return parseAnimatedBackgroundSettings(merged);
}

function hashSeedString(seed: string): number {
    let hash = 0x811c9dc5;
    for (let index = 0; index < seed.length; index += 1) {
        hash ^= seed.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

/**
 * Create a deterministic pseudo-random source (mulberry32) from a numeric
 * or string seed. Numeric seeds are sanitized like settings seeds;
 * strings are FNV-1a hashed; an undefined seed uses DEFAULT_SEED, and
 * each instance restarts the same sequence — this is the only randomness
 * source used by field generation, so output never depends on ambient
 * entropy. Returned values are in [0, 1).
 */
export function createSeededRandom(seed?: number | string): () => number {
    let state =
        typeof seed === "string" ? hashSeedString(seed) : sanitizeSeed(seed ?? DEFAULT_SEED);
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function sanitizeFieldCount(value: unknown, fallback: number): number {
    if (value === undefined) return fallback;
    if (!isFiniteNumber(value)) return fallback;
    return clampToRange(Math.trunc(value), 0, MAX_BACKGROUND_FIELD_DOTS);
}

function generateField(
    kind: "stars" | "embers",
    seed: number | string | undefined,
    count: unknown
): AnimatedBackgroundDot[] {
    const isStars = kind === "stars";
    const total = sanitizeFieldCount(count, isStars ? DEFAULT_STAR_COUNT : DEFAULT_EMBER_COUNT);
    const random = createSeededRandom(seed);
    const dots: AnimatedBackgroundDot[] = [];
    for (let index = 0; index < total; index += 1) {
        const x = roundTo(random() * 100, 2);
        const y = roundTo(random() * 100, 2);
        const size = isStars ? roundTo(1.2 + random() * 1.8, 2) : roundTo(2.0 + random() * 2.6, 2);
        const durationSeconds = isStars
            ? roundTo(5 + random() * 5, 2)
            : roundTo(9 + random() * 9, 2);
        const delaySeconds = roundTo(random() * durationSeconds, 2);
        const opacity = isStars
            ? roundTo(0.55 + random() * 0.45, 2)
            : roundTo(0.45 + random() * 0.45, 2);
        dots.push({ x, y, size, opacity, durationSeconds, delaySeconds });
    }
    return dots;
}

/**
 * Deterministic star field: `count` dots (default DEFAULT_STAR_COUNT,
 * clamped to 0..MAX_BACKGROUND_FIELD_DOTS; non-number counts use the
 * default) at stable positions for a given seed. Same seed + count always
 * yields a deep-equal field; different seeds yield different fields.
 */
export function generateStarField(seed?: number | string, count?: number): AnimatedBackgroundDot[] {
    return generateField("stars", seed, count);
}

/**
 * Deterministic ember field: like generateStarField, with larger, warmer
 * motes and longer individual cycles (default DEFAULT_EMBER_COUNT).
 */
export function generateEmberField(
    seed?: number | string,
    count?: number
): AnimatedBackgroundDot[] {
    return generateField("embers", seed, count);
}

/**
 * Field for a kind: delegates to the star/ember generators; every other
 * kind (including unknown input) yields [], since those presets need no
 * generated dots.
 */
export function generateAnimatedBackgroundField(
    kind: unknown,
    seed?: number | string,
    count?: number
): AnimatedBackgroundDot[] {
    if (kind === "stars") return generateStarField(seed, count);
    if (kind === "embers") return generateEmberField(seed, count);
    return [];
}

function sanitizeClassName(value: unknown): string {
    if (typeof value !== "string") return ANIMATED_BACKGROUND_CLASS_NAME;
    const className = value.trim();
    if (!className || className.length > 64) return ANIMATED_BACKGROUND_CLASS_NAME;
    return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(className) ? className : ANIMATED_BACKGROUND_CLASS_NAME;
}

function customPropertiesCss(colorA: string | null, colorB: string | null): string {
    const parts: string[] = [];
    if (colorA) parts.push(`--sf-bg-a:${colorA};`);
    if (colorB) parts.push(`--sf-bg-b:${colorB};`);
    return parts.join("");
}

function staticGradientCss(
    className: string,
    opacity: number,
    colorA: string | null,
    colorB: string | null
): string {
    return `.${className}{${customPropertiesCss(colorA, colorB)}opacity:${formatNumber(opacity, 4)};background:linear-gradient(135deg,${VAR_A},${VAR_B});animation:none;}`;
}

function dotLayersCss(kind: "stars" | "embers", dots: AnimatedBackgroundDot[]): string {
    return dots
        .map((dot) => {
            const color =
                kind === "stars"
                    ? `rgba(226,232,240,${formatNumber(dot.opacity, 2)})`
                    : `rgba(216,164,116,${formatNumber(roundTo(dot.opacity * 0.9, 2), 2)})`;
            return `radial-gradient(circle at ${formatNumber(dot.x)}% ${formatNumber(dot.y)}%,${color} 0px,${color} ${formatNumber(dot.size)}px,transparent ${formatNumber(roundTo(dot.size + 1.2, 2))}px)`;
        })
        .join(",");
}

function dotKeyframesCss(kind: "stars" | "embers", dots: AnimatedBackgroundDot[]): string {
    const from = Array.from({ length: dots.length + 1 }, () => "0px 0px").join(",");
    const offsets = dots
        .map((dot) => {
            const wholeX = Math.round(dot.x * 10);
            const wholeY = Math.round(dot.y * 10);
            if (kind === "stars") {
                return `${(wholeX % 13) - 6}px ${(wholeY % 9) - 4}px`;
            }
            return `${(wholeX % 17) - 8}px ${-(6 + (wholeY % 13))}px`;
        })
        .join(",");
    return `@keyframes sf-bg-${kind}{from{background-position:${from}}to{background-position:0px 0px,${offsets}}}`;
}

/**
 * Build the CSS string for a background: a class rule (default
 * `.sf-animated-background`) plus `@keyframes` for animated kinds.
 * `settings` may be any untrusted/partial input — it is sanitized via
 * parseAnimatedBackgroundSettings first. Gradients use the theme vars
 * `--sf-bg-a`/`--sf-bg-b` (overridable via settings or options colors,
 * validated by sanitizeAnimatedBackgroundColor; invalid overrides fall
 * back to the settings color, then to the theme var).
 *
 * Static fallback: when `options.reducedMotion` is true, when
 * `options.forceStatic` or `settings.forceStatic` is true, when the kind
 * is "static-gradient", or when speed is 0, animated kinds degrade to a
 * motionless gradient rule (`animation:none`, no `@keyframes`). The
 * caller owns reduced-motion detection (this module never reads
 * `window`/`matchMedia`): pass
 * `reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches`.
 * Durations are the preset base divided by speed, so speed 2 halves the
 * cycle and speed 0.5 doubles it. "none" returns "" (replace the old
 * style content with nothing). Star/ember dots come from the seeded
 * field generator using `options.seed ?? settings.seed` and
 * `options.dotCount`.
 */
export function buildAnimatedBackgroundCss(
    settings: unknown,
    options?: AnimatedBackgroundCssOptions | null
): string {
    const parsed = parseAnimatedBackgroundSettings(settings);
    if (parsed.kind === "none") return "";

    const opts: AnimatedBackgroundCssOptions = isRecord(options) ? options : {};
    const optColors = isRecord(opts.colors) ? opts.colors : null;
    const colorA =
        sanitizeAnimatedBackgroundColor(opts.colorA ?? optColors?.colorA ?? optColors?.a) ??
        parsed.colorA;
    const colorB =
        sanitizeAnimatedBackgroundColor(opts.colorB ?? optColors?.colorB ?? optColors?.b) ??
        parsed.colorB;
    const className = sanitizeClassName(opts.className);
    const classSelector = `.${className}`;

    const forceStatic =
        opts.reducedMotion === true ||
        opts.forceStatic === true ||
        parsed.forceStatic ||
        parsed.kind === "static-gradient" ||
        parsed.speed === 0;
    if (forceStatic) {
        return staticGradientCss(className, parsed.opacity, colorA, colorB);
    }

    const animatedDuration = `${formatNumber(BASE_DURATION_SECONDS[parsed.kind] / parsed.speed, 2)}s`;
    const customProps = customPropertiesCss(colorA, colorB);
    const opacityCss = formatNumber(parsed.opacity, 4);
    const gradient = `linear-gradient(135deg,${VAR_A},${VAR_B})`;

    switch (parsed.kind) {
        case "aurora":
            return [
                `${classSelector}{${customProps}opacity:${opacityCss};background:radial-gradient(90% 60% at 15% 0%,color-mix(in srgb,${VAR_A} 85%,transparent),transparent 70%),radial-gradient(80% 55% at 85% 15%,color-mix(in srgb,${VAR_B} 85%,transparent),transparent 70%),linear-gradient(160deg,${VAR_A},${VAR_B});background-size:180% 180%,180% 180%,100% 100%;animation:sf-bg-aurora ${animatedDuration} ease-in-out infinite alternate;}`,
                `@keyframes sf-bg-aurora{from{background-position:0% 0%,100% 0%,0% 0%}to{background-position:35% 25%,65% 30%,0% 0%}}`
            ].join("\n");
        case "mesh":
            return [
                `${classSelector}{${customProps}opacity:${opacityCss};background:radial-gradient(60% 50% at 20% 20%,color-mix(in srgb,${VAR_A} 90%,transparent),transparent 70%),radial-gradient(55% 45% at 80% 75%,color-mix(in srgb,${VAR_B} 90%,transparent),transparent 70%),${gradient};background-size:160% 160%,160% 160%,100% 100%;animation:sf-bg-mesh ${animatedDuration} ease-in-out infinite alternate;}`,
                `@keyframes sf-bg-mesh{from{background-position:0% 0%,100% 100%,0% 0%}to{background-position:30% 20%,70% 80%,0% 0%}}`
            ].join("\n");
        case "grid-drift":
            return [
                `${classSelector}{${customProps}opacity:${opacityCss};background-image:linear-gradient(var(--sf-bg-line,color-mix(in srgb,${VAR_B} 45%,transparent)) 1px,transparent 1px),linear-gradient(90deg,var(--sf-bg-line,color-mix(in srgb,${VAR_B} 45%,transparent)) 1px,transparent 1px),${gradient};background-size:44px 44px,44px 44px,100% 100%;animation:sf-bg-grid-drift ${animatedDuration} linear infinite;}`,
                `@keyframes sf-bg-grid-drift{from{background-position:0px 0px,0px 0px,0% 0%}to{background-position:44px 22px,-22px 44px,0% 0%}}`
            ].join("\n");
        case "stars":
        case "embers": {
            const dots = generateAnimatedBackgroundField(
                parsed.kind,
                opts.seed ?? parsed.seed,
                opts.dotCount
            );
            if (dots.length === 0) {
                return staticGradientCss(className, parsed.opacity, colorA, colorB);
            }
            const sizes = Array.from({ length: dots.length + 1 }, () => "100% 100%").join(",");
            return [
                `${classSelector}{${customProps}opacity:${opacityCss};background-image:${dotLayersCss(parsed.kind, dots)},${gradient};background-size:${sizes};background-repeat:no-repeat;animation:sf-bg-${parsed.kind} ${animatedDuration} ease-in-out infinite alternate;}`,
                dotKeyframesCss(parsed.kind, dots)
            ].join("\n");
        }
        default:
            return staticGradientCss(className, parsed.opacity, colorA, colorB);
    }
}

/**
 * Explicit static variant: always the motionless gradient fallback (no
 * `@keyframes`), exactly as buildAnimatedBackgroundCss produces for
 * reduced-motion/forceStatic/speed-0 input. "none" still returns "".
 */
export function buildStaticAnimatedBackgroundCss(
    settings: unknown,
    options?: AnimatedBackgroundCssOptions | null
): string {
    const opts: AnimatedBackgroundCssOptions = isRecord(options) ? options : {};
    return buildAnimatedBackgroundCss(settings, { ...opts, forceStatic: true });
}
