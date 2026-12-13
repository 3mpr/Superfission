/**
 * Font customization model: curated system font stacks plus user settings
 * for size scale, heading weight, letter spacing, and line height. Pure and
 * deterministic: no DOM, storage, or imports. System stacks only — no
 * webfont downloads, `@font-face`, or remote URLs; a named family such as
 * Inter in the grotesque stack only ever resolves if that font is already
 * installed locally, and every stack ends in a generic family fallback.
 *
 * Decisions where the shape left room:
 * - `fontPresetId` lookup (`getFontStack`) is safe for any input: strings
 *   are trimmed and lowercased before matching, and anything unknown (or
 *   not a string) falls back to the system stack. Presets are frozen, so
 *   the returned objects cannot be mutated by callers.
 * - `fontWeight` is the *heading* weight only: it maps
 *   normal/medium/semibold to 400/500/600 and is exposed as
 *   `--sf-font-heading-weight`; body text keeps the page's own weight.
 *   Headings use the same stack as body text by default, so `fontCssFor`
 *   returns identical `font-family` declarations for both.
 * - Numeric settings must be finite numbers; anything else (including
 *   numeric strings, `NaN`, and infinities) is repaired to the default.
 *   Valid numbers are clamped to their ranges and rounded (scale and
 *   line-height to 2 decimals, letter-spacing to 3) so stored values and
 *   CSS output stay stable.
 * - `parseFontSettings` accepts an already-parsed value or a JSON string
 *   (see serializeFontSettings); non-record/unparseable input yields the
 *   defaults, and unknown fields are stripped. String enum fields
 *   (preset id, weight) are trimmed and lowercased as a repair.
 * - CSS vars are emitted only from sanitized settings, so bogus input to
 *   `fontSettingsToCssVars`/`fontCssFor` degrades to the defaults instead
 *   of leaking raw values into a stylesheet.
 */

export type FontStackCategory = "sans" | "serif" | "mono" | "rounded";

export interface FontStackPreset {
    id: string;
    label: string;
    /** Plain CSS `font-family` stack string; never contains `url(...)`. */
    familyCss: string;
    category: FontStackCategory;
}

export type FontWeightSetting = "normal" | "medium" | "semibold";

export interface FontSettings {
    fontPresetId: string;
    fontSizeScale: number;
    fontWeight: FontWeightSetting;
    letterSpacingEm: number;
    lineHeight: number;
}

/** `font-family` declarations for body and heading text. */
export interface FontCssDeclarations {
    body: string;
    heading: string;
}

export const DEFAULT_FONT_PRESET_ID = "system";

export const FONT_SIZE_SCALE_MIN = 0.9;
export const FONT_SIZE_SCALE_MAX = 1.15;
export const FONT_SIZE_SCALE_DEFAULT = 1;

export const LETTER_SPACING_EM_MIN = -0.02;
export const LETTER_SPACING_EM_MAX = 0.05;
export const LETTER_SPACING_EM_DEFAULT = 0;

export const LINE_HEIGHT_MIN = 1.3;
export const LINE_HEIGHT_MAX = 1.8;
export const LINE_HEIGHT_DEFAULT = 1.5;

export const DEFAULT_FONT_WEIGHT: FontWeightSetting = "normal";

/** Heading-weight mapping: normal/medium/semibold -> 400/500/600. */
export const FONT_WEIGHT_VALUES: Record<FontWeightSetting, number> = Object.freeze({
    normal: 400,
    medium: 500,
    semibold: 600,
});

/**
 * Curated system stacks. Family names are referenced by name only (no
 * downloads), and every stack terminates in a generic family
 * (sans-serif/serif/monospace) so rendering always resolves.
 */
export const FONT_STACK_PRESETS: readonly FontStackPreset[] = Object.freeze([
    Object.freeze({
        id: "system",
        label: "System",
        familyCss: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        category: "sans",
    }),
    Object.freeze({
        id: "grotesque",
        label: "Grotesque",
        familyCss:
            'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        category: "sans",
    }),
    Object.freeze({
        id: "humanist",
        label: "Humanist",
        familyCss: '"Segoe UI", Candara, "Noto Sans", Verdana, Geneva, Tahoma, sans-serif',
        category: "sans",
    }),
    Object.freeze({
        id: "serif",
        label: "Serif",
        familyCss: 'Georgia, "Iowan Old Style", "Palatino Linotype", "Book Antiqua", "Times New Roman", Times, serif',
        category: "serif",
    }),
    Object.freeze({
        id: "mono",
        label: "Monospace",
        familyCss:
            'ui-monospace, "SF Mono", "Cascadia Code", "JetBrains Mono", Menlo, Consolas, "Liberation Mono", monospace',
        category: "mono",
    }),
    Object.freeze({
        id: "rounded",
        label: "Rounded",
        familyCss:
            'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        category: "rounded",
    }),
]);

const PRESETS_BY_ID = new Map<string, FontStackPreset>(FONT_STACK_PRESETS.map((preset) => [preset.id, preset]));

const DEFAULT_PRESET: FontStackPreset = PRESETS_BY_ID.get(DEFAULT_FONT_PRESET_ID) ?? FONT_STACK_PRESETS[0];

export const DEFAULT_FONT_SETTINGS: Readonly<FontSettings> = Object.freeze({
    fontPresetId: DEFAULT_FONT_PRESET_ID,
    fontSizeScale: FONT_SIZE_SCALE_DEFAULT,
    fontWeight: DEFAULT_FONT_WEIGHT,
    letterSpacingEm: LETTER_SPACING_EM_DEFAULT,
    lineHeight: LINE_HEIGHT_DEFAULT,
});

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Safe preset lookup: a string id is trimmed and lowercased, then matched
 * exactly; anything unknown (or not a string) returns the system preset.
 */
export function getFontStack(id: unknown): FontStackPreset {
    if (typeof id === "string") {
        const found = PRESETS_BY_ID.get(id.trim().toLowerCase());
        if (found) return found;
    }
    return DEFAULT_PRESET;
}

function repairNumber(value: unknown, fallback: number, min: number, max: number, decimals: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    const clamped = Math.min(max, Math.max(min, value));
    const factor = 10 ** decimals;
    const rounded = Math.round(clamped * factor) / factor;
    const normalized = rounded === 0 ? 0 : rounded;
    return Math.min(max, Math.max(min, normalized));
}

function sanitizeFontWeight(value: unknown): FontWeightSetting {
    if (typeof value === "string") {
        const key = value.trim().toLowerCase();
        if (key === "normal" || key === "medium" || key === "semibold") return key;
    }
    return DEFAULT_FONT_WEIGHT;
}

/**
 * Sanitize untrusted data into font settings. Accepts an already-parsed
 * value or a JSON string (see serializeFontSettings). Non-record /
 * unparseable input yields a copy of the defaults. Numeric fields must be
 * finite numbers and are clamped and rounded (fontSizeScale 0.9–1.15 to 2
 * decimals, letterSpacingEm -0.02–0.05 to 3 decimals, lineHeight 1.3–1.8
 * to 2 decimals); anything else repairs to the default. Unknown preset
 * ids fall back to the system stack, unknown weights to "normal", and
 * unknown fields are stripped.
 */
export function parseFontSettings(raw: unknown): FontSettings {
    let value: unknown = raw;
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return { ...DEFAULT_FONT_SETTINGS };
        }
    }
    if (!isRecord(value)) return { ...DEFAULT_FONT_SETTINGS };
    return {
        fontPresetId: getFontStack(value.fontPresetId).id,
        fontSizeScale: repairNumber(
            value.fontSizeScale,
            FONT_SIZE_SCALE_DEFAULT,
            FONT_SIZE_SCALE_MIN,
            FONT_SIZE_SCALE_MAX,
            2
        ),
        fontWeight: sanitizeFontWeight(value.fontWeight),
        letterSpacingEm: repairNumber(
            value.letterSpacingEm,
            LETTER_SPACING_EM_DEFAULT,
            LETTER_SPACING_EM_MIN,
            LETTER_SPACING_EM_MAX,
            3
        ),
        lineHeight: repairNumber(value.lineHeight, LINE_HEIGHT_DEFAULT, LINE_HEIGHT_MIN, LINE_HEIGHT_MAX, 2),
    };
}

/** Serialize by sanitizing first, so storage never holds unsanitized data. */
export function serializeFontSettings(settings: unknown): string {
    return JSON.stringify(parseFontSettings(settings));
}

/**
 * CSS custom properties for sanitized settings, suitable for applying to a
 * root element (`element.style.setProperty(name, value)` or a stylesheet).
 * Headings share the body stack (`--sf-font-heading-family` equals
 * `--sf-font-family`) and take their weight from `--sf-font-heading-weight`.
 */
export function fontSettingsToCssVars(settings: unknown): Record<string, string> {
    const clean = parseFontSettings(settings);
    const preset = getFontStack(clean.fontPresetId);
    return {
        "--sf-font-family": preset.familyCss,
        "--sf-font-heading-family": preset.familyCss,
        "--sf-font-heading-weight": String(FONT_WEIGHT_VALUES[clean.fontWeight]),
        "--sf-font-scale": String(clean.fontSizeScale),
        "--sf-letter-spacing": `${clean.letterSpacingEm}em`,
        "--sf-line-height": String(clean.lineHeight),
    };
}

/**
 * `font-family` declarations for body and heading text. Headings use the
 * same stack as body by default, so both declarations are identical; the
 * heading weight is carried separately by `--sf-font-heading-weight` (see
 * fontSettingsToCssVars), not by these declarations.
 */
export function fontCssFor(settings: unknown): FontCssDeclarations {
    const preset = getFontStack(parseFontSettings(settings).fontPresetId);
    const declaration = `font-family: ${preset.familyCss};`;
    return { body: declaration, heading: declaration };
}
