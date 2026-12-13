/**
 * Workspace / new-tab wallpapers: a small built-in preset library plus a
 * sanitized custom wallpaper URL, for use as the workspace background.
 * Pure and deterministic: no DOM, storage, or imports. Callers own
 * persistence (see parseWallpaperSetting / serializeWallpaperSetting)
 * and rendering (apply a preset's `cssBackground`, or the declarations
 * from wallpaperCssForUrl, to a dedicated background layer).
 *
 * Decisions where the shape left room:
 * - Custom URLs are HTTPS ONLY. Plain http is rejected outright (not
 *   repaired): workspace pages are usually served over https, so an http
 *   wallpaper would be blocked as mixed content anyway, and silently
 *   accepting a downgrade-prone scheme gains nothing. A credential-free
 *   absolute https URL is canonicalized via `url.href` (host lowercased,
 *   implicit trailing slash added), mirroring notes.ts.
 * - Length caps: https URLs are capped at MAX_WALLPAPER_URL_LENGTH chars.
 *   `data:image/*` URIs (raster or SVG) get the larger
 *   MAX_WALLPAPER_DATA_URI_LENGTH char cap and a decoded-size cap of
 *   MAX_WALLPAPER_DATA_BYTES bytes (base64 payloads measured after
 *   decoding, percent-encoded SVG measured on the decoded text).
 * - Content checks: a https URL whose path ends in a file extension must
 *   end in a known image extension (.png/.jpg/.jpeg/.gif/.webp/.avif/
 *   .svg/.bmp/.ico); extensionless URLs (CDN/query-driven resolvers) are
 *   accepted. Data URIs must declare an allowlisted image MIME type;
 *   raster data must be base64; percent-encoded (non-base64) data is
 *   accepted only for SVG and its decoded text must contain an `<svg`
 *   root. Raw `<`, `>`, quotes, backticks, backslashes, whitespace, and
 *   control characters are rejected everywhere, so an SVG data URI must
 *   be percent-encoded (or base64) rather than raw markup.
 * - `wallpaperCssForUrl` re-sanitizes its input instead of trusting the
 *   caller, and returns "" for anything unusable, so a URL containing
 *   `")` or a newline can never break out of the quoted `url("...")`.
 *   `blur` is pixels (0..MAX_WALLPAPER_BLUR_PX) emitted as a `filter`
 *   declaration, which is only correct on a dedicated background layer
 *   (it would blur page content if applied to a container). `dim` is a
 *   percent (0..100) black overlay layered over the image. Non-number
 *   or non-finite option values are treated as 0; out-of-range numbers
 *   are clamped.
 * - Preset ids match exactly (after trimming surrounding whitespace;
 *   case-sensitive). `dark: true` marks predominantly dark presets,
 *   meaning light foreground overlays/text are needed on top of them.
 *   `preview` and `previewColors` are the same frozen color list, kept
 *   under both names for call-site convenience.
 * - Settings repair policy in parseWallpaperSetting: unrecognized input
 *   (null, empty, bogus strings/objects, invalid JSON) repairs to
 *   `{ kind: "none" }`. A recognized preset intent (`kind: "preset"`)
 *   with a missing/unknown id repairs to the default preset, preserving
 *   the intent to have a wallpaper. A recognized custom intent
 *   (`kind: "custom"`) with an unusable URL repairs to none (there is
 *   no safe fallback image). Bare strings may be a preset id, a custom
 *   URL, "none", or a JSON-encoded setting. Objects with an
 *   unrecognized/missing `kind` are rescued only via unambiguous
 *   `id`/`presetId`/`url` fields. Extra fields are always stripped.
 */

export const MAX_WALLPAPER_URL_LENGTH = 4096;
export const MAX_WALLPAPER_DATA_URI_LENGTH = 2097152;
export const MAX_WALLPAPER_DATA_BYTES = 1572864;
export const MAX_WALLPAPER_BLUR_PX = 40;
export const MAX_WALLPAPER_DIM_PERCENT = 100;

export const DEFAULT_WALLPAPER_PRESET_ID = "dusk";

export type WallpaperPresetKind = "gradient" | "svg";

export interface WallpaperPreset {
    id: string;
    label: string;
    kind: WallpaperPresetKind;
    /** A CSS `background` value, usable directly as `background: <value>`. */
    cssBackground: string;
    /** True when the preset is predominantly dark (light overlays needed). */
    dark: boolean;
    /** Muted swatch colors describing the preset, for picker previews. */
    preview: readonly string[];
    /** Alias of `preview` (same frozen array). */
    previewColors: readonly string[];
}

export type WallpaperSetting =
    | { kind: "preset"; id: string }
    | { kind: "custom"; url: string }
    | { kind: "none" };

export interface WallpaperCssOptions {
    /** Blur in pixels, 0..MAX_WALLPAPER_BLUR_PX (default 0). */
    blur?: number;
    /** Black overlay strength as a percent, 0..100 (default 0). */
    dim?: number;
}

export const DEFAULT_WALLPAPER_SETTING: WallpaperSetting = Object.freeze<WallpaperSetting>({
    kind: "preset",
    id: DEFAULT_WALLPAPER_PRESET_ID
});

function definePreset(preset: Omit<WallpaperPreset, "previewColors">): WallpaperPreset {
    const preview = Object.freeze([...preset.preview]);
    return Object.freeze({ ...preset, preview, previewColors: preview });
}

/**
 * Built-in presets: muted gradients plus two inline-SVG scenes. Gradients
 * that have a natural theme token reference it via a CSS variable with a
 * fixed muted fallback, so the value works even where no variable is set.
 */
export const WALLPAPER_PRESETS: readonly WallpaperPreset[] = Object.freeze([
    definePreset({
        id: "dusk",
        label: "Dusk",
        kind: "gradient",
        cssBackground:
            "linear-gradient(150deg, var(--nebula-wallpaper-dusk-a, #34305c) 0%, var(--nebula-wallpaper-dusk-b, #71557a) 52%, var(--nebula-wallpaper-dusk-c, #c08a68) 100%)",
        dark: true,
        preview: ["#34305c", "#71557a", "#c08a68"]
    }),
    definePreset({
        id: "slate-mesh",
        label: "Slate Mesh",
        kind: "gradient",
        cssBackground:
            "radial-gradient(ellipse 80% 60% at 20% 20%, var(--nebula-wallpaper-slate-a, #5b6b7d) 0%, transparent 60%), radial-gradient(ellipse 70% 60% at 85% 80%, #3d4b5c 0%, transparent 55%), linear-gradient(135deg, #2e3a47 0%, #1f2731 100%)",
        dark: true,
        preview: ["#5b6b7d", "#3d4b5c", "#1f2731"]
    }),
    definePreset({
        id: "deep-forest",
        label: "Deep Forest",
        kind: "gradient",
        cssBackground:
            "radial-gradient(ellipse 90% 70% at 70% 15%, #3d5a40 0%, transparent 60%), linear-gradient(160deg, #1d3327 0%, #2e4a35 48%, #55663f 100%)",
        dark: true,
        preview: ["#1d3327", "#2e4a35", "#55663f"]
    }),
    definePreset({
        id: "warm-sand",
        label: "Warm Sand",
        kind: "gradient",
        cssBackground: "linear-gradient(155deg, #f3e5cf 0%, #e6cfb0 55%, #d9b98f 100%)",
        dark: false,
        preview: ["#f3e5cf", "#e6cfb0", "#d9b98f"]
    }),
    definePreset({
        id: "mono-ink",
        label: "Mono Ink",
        kind: "gradient",
        cssBackground: "linear-gradient(150deg, #ece9e2 0%, #d9d5cb 60%, #bdb7aa 100%)",
        dark: false,
        preview: ["#ece9e2", "#d9d5cb", "#bdb7aa"]
    }),
    definePreset({
        id: "aurora-dim",
        label: "Aurora Dim",
        kind: "gradient",
        cssBackground:
            "radial-gradient(ellipse 75% 55% at 25% 20%, var(--nebula-wallpaper-aurora-a, #2f6f6a) 0%, transparent 60%), radial-gradient(ellipse 65% 55% at 80% 75%, #4a4e7d 0%, transparent 55%), linear-gradient(140deg, #17252b 0%, #22343a 100%)",
        dark: true,
        preview: ["#2f6f6a", "#4a4e7d", "#17252b"]
    }),
    definePreset({
        id: "night-waves",
        label: "Night Waves",
        kind: "svg",
        cssBackground:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='600' viewBox='0 0 800 600'%3E%3Crect width='800' height='600' fill='%2326343d'/%3E%3Cpath d='M0 400 C 180 320 360 470 560 390 C 660 350 740 370 800 350 L800 600 L0 600 Z' fill='%23354c55'/%3E%3Cpath d='M0 480 C 220 410 430 530 640 460 C 710 438 760 450 800 440 L800 600 L0 600 Z' fill='%234b6a63'/%3E%3C/svg%3E\") center / cover no-repeat",
        dark: true,
        preview: ["#26343d", "#354c55", "#4b6a63"]
    }),
    definePreset({
        id: "paper-grid",
        label: "Paper Grid",
        kind: "svg",
        cssBackground:
            "#efe9dc url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='56'%3E%3Cpath d='M56 0H0V56' fill='none' stroke='%23b9b2a2' stroke-width='1'/%3E%3Ccircle cx='0' cy='0' r='1.5' fill='%23a79f8c'/%3E%3C/svg%3E\") repeat",
        dark: false,
        preview: ["#efe9dc", "#d8d0bf", "#b9b2a2"]
    })
]);

const PRESETS_BY_ID: ReadonlyMap<string, WallpaperPreset> = new Map(
    WALLPAPER_PRESETS.map((preset) => [preset.id, preset])
);

/**
 * Safe preset lookup: non-string input, empty strings, and unknown ids
 * yield null. Matching is exact after trimming surrounding whitespace
 * (case-sensitive). The returned preset is frozen.
 */
export function getWallpaperPreset(id: unknown): WallpaperPreset | null {
    if (typeof id !== "string") return null;
    const key = id.trim();
    if (!key) return null;
    return PRESETS_BY_ID.get(key) ?? null;
}

/** True exactly when {@link getWallpaperPreset} would find a preset. */
export function isWallpaperPresetId(value: unknown): value is string {
    return getWallpaperPreset(value) !== null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

// Characters that can never appear in a wallpaper URL we emit: they would
// let the value escape a quoted CSS url("...") or a style attribute.
const UNSAFE_URL_CHARS = /[\s\u0000-\u001f\u007f-\u009f"'`\\<>]/;

const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "avif",
    "svg",
    "bmp",
    "ico"
]);

const DATA_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
    "image/svg+xml",
    "image/bmp"
]);

function base64DecodedByteLength(payload: string): number {
    const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
    if (padding > 0) return Math.floor(payload.length / 4) * 3 - padding;
    return Math.floor((payload.length * 3) / 4);
}

function sanitizeDataUri(value: string): string | null {
    if (value.length > MAX_WALLPAPER_DATA_URI_LENGTH) return null;
    const match = /^data:([^,]*),([\s\S]*)$/i.exec(value);
    if (!match) return null;
    const meta = match[1];
    const payload = match[2];
    if (!payload) return null;
    const parts = meta.split(";");
    const mime = (parts[0] ?? "").toLowerCase();
    if (!DATA_IMAGE_MIME_TYPES.has(mime)) return null;
    let base64 = false;
    let charset: string | null = null;
    for (let index = 1; index < parts.length; index += 1) {
        const param = (parts[index] ?? "").toLowerCase();
        if (param === "base64") {
            if (base64 || index !== parts.length - 1) return null;
            base64 = true;
        } else if (param.startsWith("charset=")) {
            if (charset !== null) return null;
            const charsetValue = param.slice("charset=".length);
            if (charsetValue !== "utf-8" && charsetValue !== "us-ascii") return null;
            charset = charsetValue;
        } else {
            return null;
        }
    }
    const metaPrefix = `data:${mime}${charset ? `;charset=${charset}` : ""}`;
    if (base64) {
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(payload)) return null;
        if (payload.length % 4 === 1) return null;
        const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
        if (padding > 0 && payload.length % 4 !== 0) return null;
        if (base64DecodedByteLength(payload) > MAX_WALLPAPER_DATA_BYTES) return null;
        return `${metaPrefix};base64,${payload}`;
    }
    // Percent-encoded payloads are only meaningful for SVG text.
    if (mime !== "image/svg+xml") return null;
    if (/%(?![0-9a-fA-F]{2})/.test(payload)) return null;
    let decoded: string;
    try {
        decoded = decodeURIComponent(payload);
    } catch {
        return null;
    }
    if (new TextEncoder().encode(decoded).length > MAX_WALLPAPER_DATA_BYTES) return null;
    if (!/<svg[\s>]/i.test(decoded)) return null;
    return `${metaPrefix},${payload}`;
}

function hasAllowedImageExtension(url: URL): boolean {
    const pathname = url.pathname.toLowerCase();
    const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
    const dotIndex = lastSegment.lastIndexOf(".");
    if (dotIndex === -1) return true;
    if (dotIndex === 0) return false;
    return IMAGE_EXTENSIONS.has(lastSegment.slice(dotIndex + 1));
}

/**
 * Sanitize an untrusted custom wallpaper reference. Returns the canonical
 * URL string, or null when unusable. Accepted: credential-free absolute
 * `https:` URLs up to MAX_WALLPAPER_URL_LENGTH chars (path extension, when
 * present, must be a known image extension), and `data:image/*` URIs for
 * png/jpeg/gif/webp/avif/svg+xml/bmp up to MAX_WALLPAPER_DATA_URI_LENGTH
 * chars / MAX_WALLPAPER_DATA_BYTES decoded bytes (raster data base64-only;
 * percent-encoded data only for SVG containing an `<svg` root). Plain
 * `http:`, other schemes, relative/protocol-relative references, embedded
 * credentials, quotes/backslashes/angle brackets/whitespace/control
 * characters, text/html and other non-image data URIs are all rejected.
 * See the module header for rationale.
 */
export function sanitizeWallpaperUrl(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (!value || UNSAFE_URL_CHARS.test(value)) return null;
    if (/^data:/i.test(value)) return sanitizeDataUri(value);
    if (value.length > MAX_WALLPAPER_URL_LENGTH) return null;
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
        return null;
    }
    if (!hasAllowedImageExtension(url)) return null;
    return url.href;
}

function sanitizeBlur(value: unknown): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return 0;
    return Math.round(Math.min(Math.max(value, 0), MAX_WALLPAPER_BLUR_PX));
}

function sanitizeDimAlpha(value: unknown): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return 0;
    const percent = Math.min(Math.max(value, 0), MAX_WALLPAPER_DIM_PERCENT);
    return Number((percent / 100).toFixed(2));
}

/**
 * Build CSS declarations applying `url` as a covering background:
 * `background-image` (overlaid with a black gradient when `dim` > 0),
 * `background-position: center`, `background-size: cover`,
 * `background-repeat: no-repeat`, plus `filter: blur(<n>px)` when
 * `blur` > 0. The input is re-sanitized via sanitizeWallpaperUrl and
 * the result quoted as `url("...")` (quotes/backslashes in the value
 * are escaped as defence in depth, though sanitization already rejects
 * them), so quotes/newlines in the input cannot break out. Returns ""
 * for any unusable URL. `blur` (px, clamped 0..40) and `dim` (percent,
 * clamped 0..100) default to 0; non-number values are treated as 0.
 * Because `filter` blurs the element it is applied to, these
 * declarations are meant for a dedicated background layer element.
 */
export function wallpaperCssForUrl(url: unknown, options?: WallpaperCssOptions): string {
    const safe = sanitizeWallpaperUrl(url);
    if (!safe) return "";
    const record: Record<string, unknown> = isRecord(options) ? options : {};
    const blur = sanitizeBlur(record.blur);
    const alpha = sanitizeDimAlpha(record.dim);
    const quoted = `"${safe.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    const image =
        alpha > 0
            ? `linear-gradient(rgba(0, 0, 0, ${alpha}), rgba(0, 0, 0, ${alpha})), url(${quoted})`
            : `url(${quoted})`;
    const declarations = [
        `background-image: ${image};`,
        "background-position: center;",
        "background-size: cover;",
        "background-repeat: no-repeat;"
    ];
    if (blur > 0) declarations.push(`filter: blur(${blur}px);`);
    return declarations.join(" ");
}

/**
 * Parse a stored wallpaper setting into a sanitized WallpaperSetting.
 * Accepts the object shape, a JSON string encoding of it, or a bare
 * string (preset id, custom URL, or "none"). Repair policy (see module
 * header): unrecognized input -> `{ kind: "none" }`; a `preset`-kind
 * object with a missing/unknown id -> the default preset; a
 * `custom`-kind object with an unusable URL -> none. Custom URLs are
 * canonicalized via sanitizeWallpaperUrl; unknown fields are stripped.
 */
export function parseWallpaperSetting(raw: unknown): WallpaperSetting {
    if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (!trimmed || trimmed.toLowerCase() === "none") return { kind: "none" };
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            try {
                return parseWallpaperSetting(JSON.parse(trimmed) as unknown);
            } catch {
                return { kind: "none" };
            }
        }
        const preset = getWallpaperPreset(trimmed);
        if (preset) return { kind: "preset", id: preset.id };
        const url = sanitizeWallpaperUrl(trimmed);
        if (url) return { kind: "custom", url };
        return { kind: "none" };
    }
    if (!isRecord(raw)) return { kind: "none" };
    if (raw.kind === "preset") {
        const preset = getWallpaperPreset(raw.id ?? raw.presetId);
        return { kind: "preset", id: preset ? preset.id : DEFAULT_WALLPAPER_PRESET_ID };
    }
    if (raw.kind === "custom") {
        const url = sanitizeWallpaperUrl(raw.url);
        return url ? { kind: "custom", url } : { kind: "none" };
    }
    if (raw.kind === "none") return { kind: "none" };
    const preset = getWallpaperPreset(raw.id ?? raw.presetId);
    if (preset) return { kind: "preset", id: preset.id };
    if (Object.prototype.hasOwnProperty.call(raw, "url")) {
        const url = sanitizeWallpaperUrl(raw.url);
        return url ? { kind: "custom", url } : { kind: "none" };
    }
    return { kind: "none" };
}

/** Serialize by sanitizing first, so storage never holds unsanitized data. */
export function serializeWallpaperSetting(setting: unknown): string {
    return JSON.stringify(parseWallpaperSetting(setting));
}
