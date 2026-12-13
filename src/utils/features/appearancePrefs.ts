/**
 * Appearance / customization preferences (Settings → Appearance): accent
 * color, density, corner-radius scale, UI scale, backdrop blur, tab and
 * toolbar styles, and two chrome toggles. This module is the single model
 * the settings UI edits and the workspace consumes as CSS custom
 * properties (see appearancePrefsToCssVars). Pure and deterministic: no
 * DOM, storage, or imports; nothing here reads a clock or RNG.
 *
 * Decisions where the shape left room:
 * - Defaults reproduce the current shipped look: soft radii (the existing
 *   18px card / 12px control tokens), comfortable density, classic
 *   connected tabs at 36px, a docked full-width toolbar, the bookmarks
 *   bar shown (desktop), a spacious new-tab page, UI scale 1, 12px
 *   backdrop blur, and the muted blue accent already used for
 *   `--workspace-accent` / `--sf-accent-soft` (#7cc4ff) — deliberately
 *   not a neon/saturated custom default.
 * - Accent accepts only `#rgb` / `#rrggbb` hex (trimmed, case-insensitive
 *   input), normalized to lowercase `#rrggbb`. Named colors, rgb()/hsl(),
 *   url(), 4/8-digit hex with alpha, and every non-string are rejected:
 *   parse repairs them to the default accent, update ignores them.
 * - Numbers are strict: only finite `typeof "number"` values count
 *   (numeric strings do not). `uiScale` clamps to 0.85–1.25 and rounds
 *   to 2 decimals; `blur` clamps to 0–24 and rounds to the nearest px.
 * - Enums match case-insensitively after trimming (canonical lowercase
 *   out); unknown values repair to the field default in parse.
 * - Booleans are strict: only literal true/false count (no truthy
 *   coercion of 1 / "true" / etc.); anything else repairs to the field
 *   default (or, in a patch, keeps the base value).
 * - parse repairs field-by-field to defaults and strips unknown fields;
 *   update instead keeps the base value for present-but-invalid patch
 *   fields (so a half-typed accent never discards progress) while still
 *   clamping out-of-range numbers. Both always return a fresh object;
 *   inputs are never mutated.
 * - CSS variables live under the `--sf-` namespace that tailwind.css
 *   already uses. `--sf-radius-card` / `--sf-radius-control` keep their
 *   existing token names so an injected `:root` block cleanly overrides
 *   them; `--sf-accent-soft` / `--sf-accent-ring` are color-mix()
 *   expressions over `var(--sf-accent)` (the same technique tailwind.css
 *   uses) rather than precomputed rgba() copies that would drift from
 *   the accent. Density/tab/toolbar/radius identifier variables
 *   (`--sf-density`, `--sf-tab-style`, …) and the "1"/"0" flag variables
 *   are emitted as well so stylesheets can branch without the caller
 *   re-deriving them.
 */

export const APPEARANCE_DENSITIES = ["comfortable", "compact", "spacious"] as const;
export type AppearanceDensity = (typeof APPEARANCE_DENSITIES)[number];

export const APPEARANCE_RADII = ["sharp", "soft", "round"] as const;
export type AppearanceRadius = (typeof APPEARANCE_RADII)[number];

export const APPEARANCE_TAB_STYLES = ["pill", "classic", "compact"] as const;
export type AppearanceTabStyle = (typeof APPEARANCE_TAB_STYLES)[number];

export const APPEARANCE_TOOLBAR_STYLES = ["floating", "docked"] as const;
export type AppearanceToolbarStyle = (typeof APPEARANCE_TOOLBAR_STYLES)[number];

export const MIN_UI_SCALE = 0.85;
export const MAX_UI_SCALE = 1.25;
export const MIN_BLUR_PX = 0;
export const MAX_BLUR_PX = 24;
export const DEFAULT_ACCENT_COLOR = "#7cc4ff";

export interface AppearancePrefs {
    /** Accent color, always normalized lowercase `#rrggbb` (see normalizeAccentColor). */
    accent: string;
    /** Spacing/rhythm preset; consumed via the `--sf-density-*` variables. */
    density: AppearanceDensity;
    /** Corner-radius preset; consumed via `--sf-radius*` (px values in appearancePrefsToCssVars). */
    radius: AppearanceRadius;
    /** UI/font scale multiplier, finite and clamped to 0.85–1.25 (2dp). */
    uiScale: number;
    /** Backdrop blur radius in px, finite and clamped to 0–24 (integer). */
    blur: number;
    /** Tab-strip shape; consumed via the `--sf-tab-*` variables. */
    tabStyle: AppearanceTabStyle;
    /** Toolbar placement; consumed via the `--sf-toolbar-*` variables. */
    toolbarStyle: AppearanceToolbarStyle;
    /** Whether the bookmarks bar is shown under the toolbar. */
    showBookmarksBar: boolean;
    /** Whether the new-tab page uses its compact layout. */
    compactNewTab: boolean;
}

/** Patch for updateAppearancePrefs; every field is optional and sanitized. */
export type AppearancePrefsPatch = Partial<AppearancePrefs>;

/**
 * The current shipped look (see the file header). Frozen; parse/update
 * always return fresh unfrozen copies, never this object.
 */
export const DEFAULT_APPEARANCE_PREFS: AppearancePrefs = Object.freeze({
    accent: DEFAULT_ACCENT_COLOR,
    density: "comfortable",
    radius: "soft",
    uiScale: 1,
    blur: 12,
    tabStyle: "classic",
    toolbarStyle: "docked",
    showBookmarksBar: true,
    compactNewTab: false,
});

const DENSITY_SET: ReadonlySet<string> = new Set(APPEARANCE_DENSITIES);
const RADIUS_SET: ReadonlySet<string> = new Set(APPEARANCE_RADII);
const TAB_STYLE_SET: ReadonlySet<string> = new Set(APPEARANCE_TAB_STYLES);
const TOOLBAR_STYLE_SET: ReadonlySet<string> = new Set(APPEARANCE_TOOLBAR_STYLES);

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Normalize an accent color: accepts only `#rgb` / `#rrggbb` hex
 * (surrounding whitespace trimmed, case-insensitive) and returns
 * lowercase `#rrggbb` (`#abc` → `#aabbcc`). Everything else — named
 * colors, `rgb(...)`, `url(...)`, 4/8-digit hex with alpha, a bare
 * hex number without `#`, and all non-strings — returns null. Handy
 * for validating a color-picker/text input live before enabling save.
 */
export function normalizeAccentColor(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const match = /^#(?:([0-9a-fA-F]{3})|([0-9a-fA-F]{6}))$/.exec(value.trim());
    if (!match) return null;
    if (match[2]) return `#${match[2].toLowerCase()}`;
    const [r, g, b] = match[1];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
}

function sanitizeAccent(value: unknown, fallback: string): string {
    return normalizeAccentColor(value) ?? fallback;
}

function sanitizeEnum<T extends string>(value: unknown, allowed: ReadonlySet<string>, fallback: T): T {
    if (typeof value !== "string") return fallback;
    const normalized = value.trim().toLowerCase();
    return allowed.has(normalized) ? (normalized as T) : fallback;
}

function sanitizeUiScale(value: unknown, fallback: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    const clamped = Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, value));
    return Math.round(clamped * 100) / 100;
}

function sanitizeBlur(value: unknown, fallback: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.min(MAX_BLUR_PX, Math.max(MIN_BLUR_PX, Math.round(value)));
}

function sanitizeBoolean(value: unknown, fallback: boolean): boolean {
    return typeof value === "boolean" ? value : fallback;
}

/** Coerce an untrusted record into complete prefs, field-by-field (invalid → field default). */
function toPrefs(record: Record<string, unknown>): AppearancePrefs {
    const defaults = DEFAULT_APPEARANCE_PREFS;
    return {
        accent: sanitizeAccent(record.accent, defaults.accent),
        density: sanitizeEnum(record.density, DENSITY_SET, defaults.density),
        radius: sanitizeEnum(record.radius, RADIUS_SET, defaults.radius),
        uiScale: sanitizeUiScale(record.uiScale, defaults.uiScale),
        blur: sanitizeBlur(record.blur, defaults.blur),
        tabStyle: sanitizeEnum(record.tabStyle, TAB_STYLE_SET, defaults.tabStyle),
        toolbarStyle: sanitizeEnum(record.toolbarStyle, TOOLBAR_STYLE_SET, defaults.toolbarStyle),
        showBookmarksBar: sanitizeBoolean(record.showBookmarksBar, defaults.showBookmarksBar),
        compactNewTab: sanitizeBoolean(record.compactNewTab, defaults.compactNewTab),
    };
}

/**
 * Sanitize untrusted data into complete appearance prefs. Accepts an
 * already-parsed object or a JSON string (see serializeAppearancePrefs;
 * one level of double-encoded JSON is also tolerated). Each known field
 * is repaired independently — bad hex to the default accent, finite
 * out-of-range numbers clamped (uiScale 0.85–1.25 at 2dp, blur 0–24px
 * rounded), unknown enums to their field default, non-boolean flags to
 * their field default — and unknown fields are stripped. Anything that
 * is not a JSON object (null, arrays, numbers, unparseable/empty
 * strings) yields a fresh copy of DEFAULT_APPEARANCE_PREFS. The input
 * is never mutated and the returned object is never the defaults object.
 */
export function parseAppearancePrefs(raw: unknown): AppearancePrefs {
    let value: unknown = raw;
    if (typeof value === "string") {
        const trimmed = value.trim();
        if (!trimmed) return { ...DEFAULT_APPEARANCE_PREFS };
        try {
            value = JSON.parse(trimmed);
        } catch {
            return { ...DEFAULT_APPEARANCE_PREFS };
        }
        if (typeof value === "string") {
            try {
                value = JSON.parse(value);
            } catch {
                return { ...DEFAULT_APPEARANCE_PREFS };
            }
        }
    }
    if (!isRecord(value)) return { ...DEFAULT_APPEARANCE_PREFS };
    return toPrefs(value);
}

/** Serialize by sanitizing first, so storage never holds unsanitized data. */
export function serializeAppearancePrefs(prefs: AppearancePrefs): string {
    return JSON.stringify(parseAppearancePrefs(prefs));
}

/**
 * Apply a patch (all fields optional, sanitized as in parseAppearancePrefs;
 * unknown patch fields are ignored), returning a complete new prefs
 * object; neither input is ever mutated, and a new object is returned
 * even for an empty/bogus patch. Unlike parse, a present-but-invalid
 * patch field keeps the base value (a half-typed accent, a non-boolean
 * flag, a numeric string), while a finite out-of-range number still
 * clamps. A bogus `prefs` base is first repaired via parseAppearancePrefs.
 */
export function updateAppearancePrefs(
    prefs: AppearancePrefs,
    patch: AppearancePrefsPatch,
): AppearancePrefs {
    const base = parseAppearancePrefs(prefs);
    if (!isRecord(patch)) return base;
    const record = patch as Record<string, unknown>;
    const has = (field: string): boolean => Object.prototype.hasOwnProperty.call(record, field);
    return {
        accent: has("accent") ? sanitizeAccent(record.accent, base.accent) : base.accent,
        density: has("density")
            ? sanitizeEnum(record.density, DENSITY_SET, base.density)
            : base.density,
        radius: has("radius") ? sanitizeEnum(record.radius, RADIUS_SET, base.radius) : base.radius,
        uiScale: has("uiScale") ? sanitizeUiScale(record.uiScale, base.uiScale) : base.uiScale,
        blur: has("blur") ? sanitizeBlur(record.blur, base.blur) : base.blur,
        tabStyle: has("tabStyle")
            ? sanitizeEnum(record.tabStyle, TAB_STYLE_SET, base.tabStyle)
            : base.tabStyle,
        toolbarStyle: has("toolbarStyle")
            ? sanitizeEnum(record.toolbarStyle, TOOLBAR_STYLE_SET, base.toolbarStyle)
            : base.toolbarStyle,
        showBookmarksBar: has("showBookmarksBar")
            ? sanitizeBoolean(record.showBookmarksBar, base.showBookmarksBar)
            : base.showBookmarksBar,
        compactNewTab: has("compactNewTab")
            ? sanitizeBoolean(record.compactNewTab, base.compactNewTab)
            : base.compactNewTab,
    };
}

interface DensityTokens {
    pad: number;
    gap: number;
    controlHeight: number;
    rowHeight: number;
}

const DENSITY_TOKENS: Record<AppearanceDensity, DensityTokens> = {
    compact: { pad: 6, gap: 6, controlHeight: 32, rowHeight: 28 },
    comfortable: { pad: 10, gap: 10, controlHeight: 40, rowHeight: 36 },
    spacious: { pad: 16, gap: 16, controlHeight: 48, rowHeight: 44 },
};

interface RadiusTokens {
    radius: number;
    card: number;
    control: number;
}

// "soft" reproduces the existing tailwind.css tokens exactly
// (card 1.125rem = 18px, control 0.75rem = 12px at a 16px root).
const RADIUS_TOKENS: Record<AppearanceRadius, RadiusTokens> = {
    sharp: { radius: 4, card: 6, control: 2 },
    soft: { radius: 12, card: 18, control: 12 },
    round: { radius: 20, card: 28, control: 16 },
};

interface TabTokens {
    /** Border-radius value; classic keeps only the top corners (connected-tab look). */
    radius: string;
    height: number;
    padInline: number;
}

// "classic" reproduces the current workspace tab (10px top corners, 36px tall).
const TAB_TOKENS: Record<AppearanceTabStyle, TabTokens> = {
    pill: { radius: "999px", height: 36, padInline: 14 },
    classic: { radius: "10px 10px 0 0", height: 36, padInline: 10 },
    compact: { radius: "6px", height: 28, padInline: 8 },
};

const FLOATING_TOOLBAR_MARGIN_PX = 12;
/** Same value as tailwind.css `--sf-shadow-card`. */
const FLOATING_TOOLBAR_SHADOW = "0 12px 32px rgb(0 0 0 / 0.28)";
/** Root font size `--sf-font-size` is derived from. */
const BASE_FONT_SIZE_PX = 16;

function formatNumber(value: number): string {
    return String(Math.round(value * 100) / 100);
}

/**
 * Map prefs to CSS custom properties under the `--sf-` namespace,
 * sanitizing the input first (bogus values repair exactly as in
 * parseAppearancePrefs). Lengths are emitted in px and are NOT scaled
 * by uiScale — consumers that want scaled geometry can combine e.g.
 * `calc(var(--sf-radius) * var(--sf-ui-scale))`. Key insertion order is
 * deterministic (accent, density, radius, scale, blur, tabs, toolbar,
 * flags) and matches appearancePrefsToCssText.
 *
 * Variables:
 * - `--sf-accent`: normalized `#rrggbb` accent.
 * - `--sf-accent-soft` / `--sf-accent-ring`: color-mix() over
 *   `var(--sf-accent)` at 14% / 55% (mirrors tailwind.css usage).
 * - `--sf-density`: the density identifier.
 * - `--sf-density-pad` / `--sf-density-gap`: compact 6px, comfortable
 *   10px, spacious 16px.
 * - `--sf-density-control-height`: compact 32px, comfortable 40px,
 *   spacious 48px.
 * - `--sf-density-row-height`: compact 28px, comfortable 36px,
 *   spacious 44px.
 * - `--sf-radius-scale`: the radius identifier.
 * - `--sf-radius` (base token for new surfaces), `--sf-radius-card`,
 *   `--sf-radius-control`: sharp 4/6/2px, soft 12/18/12px,
 *   round 20/28/16px (card/control keep their existing token names).
 * - `--sf-ui-scale` and its alias `--sf-font-scale`: the clamped
 *   multiplier as a bare number ("1", "1.1", …).
 * - `--sf-font-size`: 16px × uiScale ("13.6px"…"20px").
 * - `--sf-blur`: blur radius as a length ("12px");
 *   `--sf-blur-filter`: ready-to-use `blur(12px)` for backdrop-filter.
 * - `--sf-tab-style`: the tab-style identifier.
 * - `--sf-tab-radius`: pill `999px`, classic `10px 10px 0 0` (top
 *   corners only — the tab sits flush on the toolbar), compact `6px`.
 * - `--sf-tab-height`: pill/classic 36px, compact 28px.
 * - `--sf-tab-pad-inline`: pill 14px, classic 10px, compact 8px.
 * - `--sf-toolbar-style`: the toolbar-style identifier.
 * - `--sf-toolbar-margin` / `--sf-toolbar-radius` /
 *   `--sf-toolbar-shadow`: floating `12px` / the card radius for the
 *   active radius scale / the shared card shadow; docked `0px` /
 *   `0px` / `none` (flush, current look).
 * - `--sf-show-bookmarks-bar` / `--sf-compact-new-tab`: `"1"`/`"0"`
 *   flags for stylesheet branching (show/hide via display, etc.).
 */
export function appearancePrefsToCssVars(prefs: AppearancePrefs): Record<string, string> {
    const clean = parseAppearancePrefs(prefs);
    const density = DENSITY_TOKENS[clean.density];
    const radius = RADIUS_TOKENS[clean.radius];
    const tab = TAB_TOKENS[clean.tabStyle];
    const floating = clean.toolbarStyle === "floating";
    const scale = formatNumber(clean.uiScale);
    return {
        "--sf-accent": clean.accent,
        "--sf-accent-soft": "color-mix(in srgb, var(--sf-accent) 14%, transparent)",
        "--sf-accent-ring": "color-mix(in srgb, var(--sf-accent) 55%, transparent)",
        "--sf-density": clean.density,
        "--sf-density-pad": `${density.pad}px`,
        "--sf-density-gap": `${density.gap}px`,
        "--sf-density-control-height": `${density.controlHeight}px`,
        "--sf-density-row-height": `${density.rowHeight}px`,
        "--sf-radius-scale": clean.radius,
        "--sf-radius": `${radius.radius}px`,
        "--sf-radius-card": `${radius.card}px`,
        "--sf-radius-control": `${radius.control}px`,
        "--sf-ui-scale": scale,
        "--sf-font-scale": scale,
        "--sf-font-size": `${formatNumber(BASE_FONT_SIZE_PX * clean.uiScale)}px`,
        "--sf-blur": `${clean.blur}px`,
        "--sf-blur-filter": `blur(${clean.blur}px)`,
        "--sf-tab-style": clean.tabStyle,
        "--sf-tab-radius": tab.radius,
        "--sf-tab-height": `${tab.height}px`,
        "--sf-tab-pad-inline": `${tab.padInline}px`,
        "--sf-toolbar-style": clean.toolbarStyle,
        "--sf-toolbar-margin": floating ? `${FLOATING_TOOLBAR_MARGIN_PX}px` : "0px",
        "--sf-toolbar-radius": floating ? `${radius.card}px` : "0px",
        "--sf-toolbar-shadow": floating ? FLOATING_TOOLBAR_SHADOW : "none",
        "--sf-show-bookmarks-bar": clean.showBookmarksBar ? "1" : "0",
        "--sf-compact-new-tab": clean.compactNewTab ? "1" : "0",
    };
}

/**
 * Ready-to-inject `:root { ... }` block for appearancePrefsToCssVars:
 * one `  --name: value;` line per variable in the documented order,
 * LF-joined, ending with `}` and no trailing newline. Deterministic
 * for equal (post-sanitization) prefs. Inject after tailwind.css (or
 * scope it to the workspace element) so `--sf-radius-card` /
 * `--sf-radius-control` overrides land in the intended cascade order.
 */
export function appearancePrefsToCssText(prefs: AppearancePrefs): string {
    const lines = Object.entries(appearancePrefsToCssVars(prefs)).map(
        ([name, value]) => `  ${name}: ${value};`,
    );
    return `:root {\n${lines.join("\n")}\n}`;
}
