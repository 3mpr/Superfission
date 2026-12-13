/**
 * Curated accent-color palettes: ten muted, cohesive families (glacial
 * blue, sage, amber clay, rosewood, violet dusk, teal lagoon, graphite,
 * sandstone, muted coral, mint) instead of pure-neon slop. Pure and
 * deterministic: no DOM, storage, or imports; the contrast helpers are
 * plain WCAG relative-luminance math with no dependencies.
 *
 * Decisions where the spec left room:
 * - Every color is lowercase `#rrggbb`. `accentHover` is a darker step of
 *   the same family (hover state), `accentSoft` is a pale tint of the
 *   accent for subtle selected/chip backgrounds, and `onAccent` is the
 *   text color to place *on* `accent`.
 * - `dark` describes the accent itself: `true` when the accent is a deep
 *   color meant to carry light text (`onAccent` is white), `false` when
 *   the accent is light and carries dark ink (`sandstone`, `mint`). It
 *   says nothing about the surrounding UI surface.
 * - Accessibility is a property of the built-ins, verified by the test
 *   suite with `contrastRatio` below: every palette's `onAccent` meets
 *   WCAG AA normal-text contrast (>= 4.5:1) against its `accent`. The
 *   weakest built-in pair is amber clay at ~5.18:1; no fudging of the
 *   math was needed to clear 4.5. `bestOnAccent` picks black or white,
 *   whichever contrasts more; for any valid color one of them always
 *   reaches >= ~4.58:1 (the crossover luminance).
 * - `getAccentPalette` never throws and always returns a palette: a
 *   non-string, blank, or unknown id falls back to the default palette
 *   (`glacial-blue`, the first entry). Matching trims whitespace and is
 *   case-insensitive.
 * - Hex inputs to the contrast helpers are accepted generously
 *   (`#rrggbb`, `#rgb`, with or without `#`, any case, surrounding
 *   whitespace) and normalized to lowercase `#rrggbb`. Unparseable input
 *   never produces NaN: `contrastRatio` yields 1 (the minimum ratio),
 *   `bestOnAccent` yields `#ffffff` (both candidates tie at 1), and
 *   `isAccessiblePair` is false at the default threshold.
 * - `accentPaletteCssVars` is total: missing/invalid fields fall back
 *   per-field to the default palette's swatch, except a missing/invalid
 *   `onAccent`, which is derived from the sanitized accent via
 *   `bestOnAccent` so text on a custom accent stays readable. It accepts
 *   a palette ({ swatches }), a bare swatches object, or anything else
 *   (which yields the default palette's vars).
 * - `ACCENT_PALETTES` and its entries are frozen; treat the returned
 *   palettes as read-only shared constants.
 */

export interface AccentSwatches {
    accent: string;
    accentHover: string;
    accentSoft: string;
    onAccent: string;
}

export interface AccentPalette {
    id: string;
    label: string;
    swatches: AccentSwatches;
    /** True when `accent` is a deep color carrying light (`#ffffff`) text. */
    dark: boolean;
}

/** Palette returned by getAccentPalette for unknown/blank/non-string ids. */
export const DEFAULT_ACCENT_PALETTE_ID = "glacial-blue";

const DEFAULT_MIN_RATIO = 4.5;

export const ACCENT_PALETTES: AccentPalette[] = [
    {
        id: "glacial-blue",
        label: "Glacial Blue",
        swatches: {
            accent: "#2f6f8e",
            accentHover: "#245c76",
            accentSoft: "#d9e9f1",
            onAccent: "#ffffff",
        },
        dark: true,
    },
    {
        id: "sage",
        label: "Sage",
        swatches: {
            accent: "#546b4c",
            accentHover: "#435a3e",
            accentSoft: "#e0e7d8",
            onAccent: "#ffffff",
        },
        dark: true,
    },
    {
        id: "amber-clay",
        label: "Amber Clay",
        swatches: {
            accent: "#a05c28",
            accentHover: "#8a4f21",
            accentSoft: "#f3e3cf",
            onAccent: "#ffffff",
        },
        dark: true,
    },
    {
        id: "rosewood",
        label: "Rosewood",
        swatches: {
            accent: "#86444d",
            accentHover: "#6f3841",
            accentSoft: "#f0dfe1",
            onAccent: "#ffffff",
        },
        dark: true,
    },
    {
        id: "violet-dusk",
        label: "Violet Dusk",
        swatches: {
            accent: "#625090",
            accentHover: "#50407a",
            accentSoft: "#e4e0f0",
            onAccent: "#ffffff",
        },
        dark: true,
    },
    {
        id: "teal-lagoon",
        label: "Teal Lagoon",
        swatches: {
            accent: "#226f68",
            accentHover: "#1b5b55",
            accentSoft: "#d5ebe7",
            onAccent: "#ffffff",
        },
        dark: true,
    },
    {
        id: "graphite",
        label: "Graphite",
        swatches: {
            accent: "#454a50",
            accentHover: "#363b41",
            accentSoft: "#e3e5e8",
            onAccent: "#ffffff",
        },
        dark: true,
    },
    {
        id: "sandstone",
        label: "Sandstone",
        swatches: {
            accent: "#d9c7a5",
            accentHover: "#bfa071",
            accentSoft: "#f4ecdb",
            onAccent: "#2b2418",
        },
        dark: false,
    },
    {
        id: "coral-muted",
        label: "Muted Coral",
        swatches: {
            accent: "#ac4e3a",
            accentHover: "#9e4533",
            accentSoft: "#f7e1da",
            onAccent: "#ffffff",
        },
        dark: true,
    },
    {
        id: "mint",
        label: "Mint",
        swatches: {
            accent: "#8fc7a8",
            accentHover: "#7daf8f",
            accentSoft: "#e4f2e9",
            onAccent: "#1e3328",
        },
        dark: false,
    },
];

for (const palette of ACCENT_PALETTES) {
    Object.freeze(palette.swatches);
    Object.freeze(palette);
}
Object.freeze(ACCENT_PALETTES);

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Normalize a hex color to lowercase `#rrggbb`. Accepts `#rrggbb` and
 * `#rgb`, with or without the leading `#`, any case, and surrounding
 * whitespace. Returns null for anything else (non-strings included).
 */
function normalizeHex(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim().replace(/^#/, "").toLowerCase();
    if (/^[0-9a-f]{3}$/.test(trimmed)) {
        return `#${trimmed.split("").map((digit) => digit + digit).join("")}`;
    }
    return /^[0-9a-f]{6}$/.test(trimmed) ? `#${trimmed}` : null;
}

function channelLuminance(channel: number): number {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

// WCAG relative luminance of a normalized `#rrggbb` color.
function relativeLuminance(hex: string): number {
    const red = parseInt(hex.slice(1, 3), 16);
    const green = parseInt(hex.slice(3, 5), 16);
    const blue = parseInt(hex.slice(5, 7), 16);
    return (
        0.2126 * channelLuminance(red) +
        0.7152 * channelLuminance(green) +
        0.0722 * channelLuminance(blue)
    );
}

/**
 * WCAG contrast ratio between two hex colors, in [1, 21]: relative
 * luminances are linearized per-channel (sRGB), then (Llight + 0.05) /
 * (Ldark + 0.05). Symmetric; identical colors yield 1 and black/white
 * yield 21. Inputs use the generous hex rules of normalizeHex;
 * unparseable input yields 1 instead of NaN.
 */
export function contrastRatio(hexA: unknown, hexB: unknown): number {
    const a = normalizeHex(hexA);
    const b = normalizeHex(hexB);
    if (!a || !b) return 1;
    const lumA = relativeLuminance(a);
    const lumB = relativeLuminance(b);
    const lighter = Math.max(lumA, lumB);
    const darker = Math.min(lumA, lumB);
    return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The more readable of `#000000` / `#ffffff` as a foreground color on
 * `accent` (ties go to white). For any valid color the winner reaches
 * >= ~4.58:1; unparseable input yields `#ffffff`.
 */
export function bestOnAccent(accent: unknown): string {
    const normalized = normalizeHex(accent);
    if (!normalized) return "#ffffff";
    const onWhite = contrastRatio(normalized, "#ffffff");
    const onBlack = contrastRatio(normalized, "#000000");
    return onWhite >= onBlack ? "#ffffff" : "#000000";
}

/**
 * Whether `foreground` on `background` meets `minRatio` (default 4.5,
 * the WCAG AA normal-text threshold). A `minRatio` that is not a finite
 * number >= 1 falls back to 4.5. Unparseable colors have ratio 1, so
 * they fail at any threshold above 1.
 */
export function isAccessiblePair(
    foreground: unknown,
    background: unknown,
    minRatio: unknown = DEFAULT_MIN_RATIO
): boolean {
    const threshold =
        typeof minRatio === "number" && Number.isFinite(minRatio) && minRatio >= 1
            ? minRatio
            : DEFAULT_MIN_RATIO;
    return contrastRatio(foreground, background) >= threshold;
}

function defaultPalette(): AccentPalette {
    return ACCENT_PALETTES.find((palette) => palette.id === DEFAULT_ACCENT_PALETTE_ID) ?? ACCENT_PALETTES[0];
}

/**
 * Look up a built-in palette by id (trimmed, case-insensitive). Any
 * unusable id — non-string, blank, or unknown — falls back to the
 * default palette (`glacial-blue`). Returns the shared frozen entry
 * from ACCENT_PALETTES; never throws.
 */
export function getAccentPalette(id: unknown): AccentPalette {
    if (typeof id === "string") {
        const wanted = id.trim().toLowerCase();
        if (wanted) {
            const found = ACCENT_PALETTES.find((palette) => palette.id === wanted);
            if (found) return found;
        }
    }
    return defaultPalette();
}

// Extract a raw swatches record from a palette ({ swatches }), a bare
// swatches object, or anything else ({}). Never throws.
function swatchesOf(value: unknown): Record<string, unknown> {
    if (!isRecord(value)) return {};
    if (isRecord(value.swatches)) return value.swatches;
    return value;
}

/**
 * CSS custom properties for a palette:
 * `{ "--sf-accent", "--sf-accent-hover", "--sf-accent-soft",
 * "--sf-on-accent" }`, each a normalized lowercase `#rrggbb`. Accepts a
 * palette or a bare swatches object. Missing/invalid fields fall back
 * per-field to the default palette, except `onAccent`, which is derived
 * via bestOnAccent from the sanitized accent. Bogus input therefore
 * yields the default palette's vars (with its onAccent). Never throws.
 */
export function accentPaletteCssVars(palette: unknown): Record<string, string> {
    const fallback = defaultPalette().swatches;
    const swatches = swatchesOf(palette);
    const accent = normalizeHex(swatches.accent) ?? fallback.accent;
    const accentHover = normalizeHex(swatches.accentHover) ?? fallback.accentHover;
    const accentSoft = normalizeHex(swatches.accentSoft) ?? fallback.accentSoft;
    const onAccent = normalizeHex(swatches.onAccent) ?? bestOnAccent(accent);
    return {
        "--sf-accent": accent,
        "--sf-accent-hover": accentHover,
        "--sf-accent-soft": accentSoft,
        "--sf-on-accent": onAccent,
    };
}
