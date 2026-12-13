/**
 * User custom CSS for Settings -> Appearance: free-form CSS that lets
 * users restyle Superfission. Pure and deterministic: no DOM, storage, or
 * imports. Callers persist `serializeCustomCssSetting` output under
 * CUSTOM_CSS_STORAGE_KEY and inject `wrapScopedCss` output as the
 * textContent of a dedicated `<style id="superfission-custom-css">`
 * element (CUSTOM_CSS_STYLE_ID) appended last so it wins the cascade.
 * Never interpolate the CSS into innerHTML; sanitizing is defense in
 * depth on top of the textContent contract, not a substitute for it.
 *
 * Decisions where the shape left room:
 * - No selector scoping. The contemplated `.sf-custom-scope` prefix was
 *   rejected: appearance CSS is meant to restyle the whole app (body,
 *   headers, sidebars), and prefixing would silently break rules for
 *   elements outside any scope wrapper (and cannot be done reliably
 *   without a full CSS parser for @media/@keyframes/comma lists).
 *   Isolation comes from the dedicated style element instead.
 *   `wrapScopedCss` therefore returns the sanitized CSS unscoped; the
 *   name is kept for the originally contemplated API, and
 *   `prepareCustomCssForStyleElement` is the same function under an
 *   accurate name.
 * - URL policy (the safe option): every `url(...)` is removed
 *   (replaced with `none`) except (a) `data:image/*` raster images
 *   (png, jpeg/jpg, gif, webp, bmp, avif, ico/x-icon) and SVG
 *   (`image/svg+xml`; literal script elements are stripped by the
 *   breakout pass and percent-encoded script payloads rejected), and
 *   (b) same-document fragment references (`url(#gradient)`).
 *   Remote/relative URLs, `javascript:`/`vbscript:`/`data:text/html`,
 *   and data fonts are all removed: custom CSS cannot fetch anything.
 * - `@import` (any form) and `@charset` statements are removed whole;
 *   legacy IE `expression(...)` calls become `none`; `behavior:` and
 *   `-moz-binding` declarations are removed; script elements and
 *   `</style>` breakouts are removed; HTML comments (`<!-- ... -->`)
 *   are removed whole, stray comment tokens stripped.
 * - This is a scanner/regex sanitizer, not a full CSS parser, and it
 *   errs on the side of removal: dangerous-looking text inside strings
 *   or comments may be stripped too. Normal rules pass through
 *   unchanged apart from CRLF normalization, control-character
 *   replacement, optional truncation, and outer trimming.
 * - Length is capped at CUSTOM_CSS_MAX_LENGTH chars of normalized
 *   text, truncated before sanitizing so the retained prefix is still
 *   scanned. Replacements never expand the text, so the result is
 *   within the cap. Non-string input sanitizes to empty CSS with no
 *   warnings.
 * - Warnings are stable machine-readable codes (see CustomCssWarning),
 *   deduplicated, in pipeline order: truncated, control-chars-removed,
 *   html-comment-removed, style-breakout-removed, import-removed,
 *   at-rule-removed, behavior-removed/binding-removed (encounter
 *   order), expression-removed, url-removed.
 */

export const CUSTOM_CSS_MAX_LENGTH = 20000;
export const CUSTOM_CSS_STORAGE_KEY = "superfission-custom-css";
export const CUSTOM_CSS_STYLE_ID = "superfission-custom-css";

/**
 * Stable warning codes emitted by sanitizeCustomCss:
 * - "truncated": input exceeded CUSTOM_CSS_MAX_LENGTH and was cut.
 * - "control-chars-removed": bytes other than tab/LF/form-feed were
 *   replaced with spaces.
 * - "html-comment-removed": an HTML comment (or stray token) was removed.
 * - "style-breakout-removed": a `</style>` closer or script element
 *   removed.
 * - "import-removed": an `@import` statement was removed.
 * - "at-rule-removed": an `@charset` statement was removed.
 * - "behavior-removed": a `behavior:` declaration was removed.
 * - "binding-removed": a `-moz-binding` declaration was removed.
 * - "expression-removed": an `expression(...)` call became `none`.
 * - "url-removed": a disallowed `url(...)` (including javascript:,
 *   vbscript:, and data:text/html URLs) became `none`, or a bare
 *   dangerous scheme token outside url() was stripped.
 */
export type CustomCssWarning =
    | "truncated"
    | "control-chars-removed"
    | "html-comment-removed"
    | "style-breakout-removed"
    | "import-removed"
    | "at-rule-removed"
    | "behavior-removed"
    | "binding-removed"
    | "expression-removed"
    | "url-removed";

export const CUSTOM_CSS_WARNING_CODES: readonly CustomCssWarning[] = [
    "truncated",
    "control-chars-removed",
    "html-comment-removed",
    "style-breakout-removed",
    "import-removed",
    "at-rule-removed",
    "behavior-removed",
    "binding-removed",
    "expression-removed",
    "url-removed"
];

export interface SanitizedCustomCss {
    css: string;
    warnings: CustomCssWarning[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

// A setting may arrive as a bare CSS string, a sanitized result, or a
// settings record carrying the CSS under `css`/`customCss`; anything
// else passes through to sanitizeCustomCss (non-strings become empty).
function cssTextFromSetting(value: unknown): unknown {
    if (typeof value === "string") return value;
    if (isRecord(value)) {
        if (typeof value.css === "string") return value.css;
        if (typeof value.customCss === "string") return value.customCss;
    }
    return value;
}

const RASTER_IMAGE_TYPES = new Set([
    "png",
    "jpeg",
    "jpg",
    "gif",
    "webp",
    "bmp",
    "avif",
    "ico",
    "x-icon",
    "vnd.microsoft.icon"
]);

function hasDangerousSvgPayload(value: string): boolean {
    let decoded = value;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        // Keep the raw text; the checks below still run against it.
    }
    const lower = decoded.toLowerCase();
    return (
        lower.includes("<script") || lower.includes("javascript:") || lower.includes("vbscript:")
    );
}

// The url() keep-list: same-document fragments and inline raster/SVG
// images only. Everything else (remote, relative, script schemes,
// data:text/html, data fonts, empty) is removed.
function isAllowedUrl(innerRaw: string): boolean {
    let value = innerRaw.trim();
    if (!value) return false;
    const first = value[0];
    if (first === '"' || first === "'") {
        let end = -1;
        let escaped = false;
        for (let i = 1; i < value.length; i++) {
            const ch = value[i];
            if (escaped) {
                escaped = false;
            } else if (ch === "\\") {
                escaped = true;
            } else if (ch === first) {
                end = i;
                break;
            }
        }
        if (end < 0) return false;
        if (value.slice(end + 1).trim() !== "") return false;
        value = value.slice(1, end);
        if (!value) return false;
    }
    if (value.startsWith("#")) return !/\s/.test(value);
    const lower = value.toLowerCase();
    if (!lower.startsWith("data:")) return false;
    const commaIndex = value.indexOf(",");
    if (commaIndex < 0 || commaIndex === value.length - 1) return false;
    const mediaType = lower.slice(5, commaIndex).split(";")[0].trim();
    if (!mediaType.startsWith("image/")) return false;
    const subtype = mediaType.slice("image/".length);
    if (subtype === "svg+xml") {
        // SVG data URIs may contain whitespace; as a CSS image they are
        // script-free in browsers. Literal <script> elements were already
        // stripped by the breakout pass; reject encoded script payloads.
        return !hasDangerousSvgPayload(value);
    }
    if (!RASTER_IMAGE_TYPES.has(subtype)) return false;
    if (/\s/.test(value)) return false;
    if (hasDangerousSvgPayload(value)) return false;
    return true;
}

// Index just past the `)` matching css[openIndex], respecting quoted
// strings, escapes, and /* */ comments; unbalanced input runs to EOF.
function findClosingParen(css: string, openIndex: number): number {
    let depth = 0;
    let quote: string | null = null;
    let escaped = false;
    let inComment = false;
    for (let i = openIndex; i < css.length; i++) {
        const ch = css[i];
        const next = css[i + 1] ?? "";
        if (inComment) {
            if (ch === "*" && next === "/") {
                inComment = false;
                i++;
            }
            continue;
        }
        if (quote) {
            if (escaped) {
                escaped = false;
            } else if (ch === "\\") {
                escaped = true;
            } else if (ch === quote) {
                quote = null;
            }
            continue;
        }
        if (ch === "/" && next === "*") {
            inComment = true;
            i++;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
        } else if (ch === "(") {
            depth++;
        } else if (ch === ")") {
            depth--;
            if (depth === 0) return i + 1;
        }
    }
    return css.length;
}

const IDENTIFIER_CHAR = /[A-Za-z0-9_\\-]/;

// Replace every `name(...)` call for which keep(inner) is false with
// `none`. Matches glued to a longer identifier (e.g. `myurl(`) are not
// the CSS function and are left alone.
function replaceCssFunctionCalls(
    css: string,
    functionName: string,
    warnings: Set<CustomCssWarning>,
    warning: CustomCssWarning,
    keep: (inner: string) => boolean
): string {
    const pattern = new RegExp(`${functionName}\\s*\\(`, "gi");
    let result = "";
    let cursor = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(css)) !== null) {
        const previous = match.index > 0 ? css[match.index - 1] : "";
        if (IDENTIFIER_CHAR.test(previous)) {
            pattern.lastIndex = match.index + functionName.length;
            continue;
        }
        const openIndex = match.index + match[0].length - 1;
        const endIndex = findClosingParen(css, openIndex);
        const innerEnd =
            endIndex > openIndex && css[endIndex - 1] === ")" ? endIndex - 1 : endIndex;
        const inner = css.slice(openIndex + 1, innerEnd);
        if (keep(inner)) {
            pattern.lastIndex = endIndex;
            continue;
        }
        result += `${css.slice(cursor, match.index)}none`;
        cursor = endIndex;
        warnings.add(warning);
        pattern.lastIndex = endIndex;
    }
    return result + css.slice(cursor);
}

// Index just past the `;` ending the at-rule starting at `start`
// (respecting strings/comments), or at a `{` / EOF for malformed input.
function atRuleStatementEnd(css: string, start: number): number {
    let quote: string | null = null;
    let escaped = false;
    let inComment = false;
    for (let i = start; i < css.length; i++) {
        const ch = css[i];
        const next = css[i + 1] ?? "";
        if (inComment) {
            if (ch === "*" && next === "/") {
                inComment = false;
                i++;
            }
            continue;
        }
        if (quote) {
            if (escaped) {
                escaped = false;
            } else if (ch === "\\") {
                escaped = true;
            } else if (ch === quote) {
                quote = null;
            }
            continue;
        }
        if (ch === "/" && next === "*") {
            inComment = true;
            i++;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
        } else if (ch === ";") {
            return i + 1;
        } else if (ch === "{") {
            return i;
        }
    }
    return css.length;
}

function removeAtRuleStatement(
    css: string,
    keyword: string,
    warning: CustomCssWarning,
    warnings: Set<CustomCssWarning>
): string {
    const pattern = new RegExp(`@${keyword}\\b`, "gi");
    let result = "";
    let cursor = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(css)) !== null) {
        const previous = match.index > 0 ? css[match.index - 1] : "";
        if (IDENTIFIER_CHAR.test(previous)) {
            pattern.lastIndex = match.index + keyword.length + 1;
            continue;
        }
        const endIndex = atRuleStatementEnd(css, match.index);
        result += css.slice(cursor, match.index);
        cursor = endIndex;
        warnings.add(warning);
        pattern.lastIndex = endIndex;
    }
    return result + css.slice(cursor);
}

// Remove `behavior:` / `-moz-binding:` declarations. Anchored to a
// declaration start (`{`, `;`, or line start) so selectors such as
// `.behavior:hover` are untouched. The terminating `;`/`}` is kept.
function removeDangerousDeclarations(css: string, warnings: Set<CustomCssWarning>): string {
    return css.replace(
        /(^|[;{])(\s*)(behavior|-moz-binding)(\s*:[^;}]*)(?=;|}|$)/gim,
        (_match: string, prefix: string, indent: string, property: string) => {
            warnings.add(
                property.toLowerCase() === "behavior" ? "behavior-removed" : "binding-removed"
            );
            return `${prefix}${indent}`;
        }
    );
}

// Strip bare dangerous scheme tokens left outside url() (e.g. in a
// content string). Token only; surrounding text is kept.
function removeBareDangerousSchemes(css: string, warnings: Set<CustomCssWarning>): string {
    let removed = false;
    let result = css.replace(/\b(?:javascript|vbscript)\s*:/gi, () => {
        removed = true;
        return "";
    });
    result = result.replace(/\bdata\s*:\s*text\/html\b/gi, () => {
        removed = true;
        return "";
    });
    if (removed) warnings.add("url-removed");
    return result;
}

/**
 * Sanitize raw user CSS. Non-string input yields empty CSS and no
 * warnings. CRLF/CR normalize to LF, control characters other than
 * tab/LF/form-feed become spaces, text is capped at
 * CUSTOM_CSS_MAX_LENGTH chars (truncated, then scanned), dangerous
 * constructs are removed as described in the module header, and the
 * result is trimmed. Warnings are deduplicated stable codes in
 * pipeline order (see CustomCssWarning).
 */
export function sanitizeCustomCss(raw: unknown): SanitizedCustomCss {
    if (typeof raw !== "string") return { css: "", warnings: [] };
    const warnings = new Set<CustomCssWarning>();

    let css = raw.replace(/\r\n?/g, "\n");
    if (css.length > CUSTOM_CSS_MAX_LENGTH) {
        css = css.slice(0, CUSTOM_CSS_MAX_LENGTH);
        warnings.add("truncated");
    }
    if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]/.test(css)) {
        warnings.add("control-chars-removed");
        css = css.replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]/g, " ");
    }

    // HTML comments: paired blocks go whole; stray tokens are stripped.
    const hadHtmlComment = /<!--[\s\S]*?-->/.test(css) || /<!--|-->/.test(css);
    css = css.replace(/<!--[\s\S]*?-->/g, "");
    css = css.replace(/<!--|-->/g, "");
    if (hadHtmlComment) warnings.add("html-comment-removed");

    // Script elements (with content) and `</style>` breakouts. Script
    // removal runs first so a breakout split by a script tag rejoins
    // and is then caught by the style-closer pass.
    let hadBreakout = false;
    css = css.replace(/<\s*script\b[^>]*>[\s\S]*?(?:<\s*\/\s*script\s*>|$)/gi, () => {
        hadBreakout = true;
        return "";
    });
    css = css.replace(/<\s*\/\s*style\b[^>]*>?/gi, () => {
        hadBreakout = true;
        return "";
    });
    if (hadBreakout) warnings.add("style-breakout-removed");

    css = removeAtRuleStatement(css, "import", "import-removed", warnings);
    css = removeAtRuleStatement(css, "charset", "at-rule-removed", warnings);
    css = removeDangerousDeclarations(css, warnings);
    css = replaceCssFunctionCalls(css, "expression", warnings, "expression-removed", () => false);
    css = replaceCssFunctionCalls(css, "url", warnings, "url-removed", (inner) =>
        isAllowedUrl(inner)
    );
    css = removeBareDangerousSchemes(css, warnings);

    return { css: css.trim(), warnings: [...warnings] };
}

/**
 * Parse a stored custom-CSS setting into sanitized CSS. Accepts a bare
 * CSS string (the serialize output), a JSON string encoding one or a
 * record with a string `css`/`customCss` field, a sanitized result, or
 * such a record directly. Anything else yields empty CSS.
 */
export function parseCustomCssSetting(raw: unknown): SanitizedCustomCss {
    if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith('"')) {
            try {
                const parsed = JSON.parse(trimmed) as unknown;
                if (typeof parsed === "string") return sanitizeCustomCss(parsed);
                if (isRecord(parsed)) return sanitizeCustomCss(cssTextFromSetting(parsed));
            } catch {
                // Not JSON after all: treat the input as bare CSS.
            }
        }
        return sanitizeCustomCss(raw);
    }
    return sanitizeCustomCss(cssTextFromSetting(raw));
}

/**
 * Serialize CSS for storage under CUSTOM_CSS_STORAGE_KEY: the
 * sanitized CSS text (plain, not JSON). Accepts a raw CSS string, a
 * sanitized result, or a record with `css`/`customCss`. Sanitizing
 * first means storage never holds unsanitized CSS, and
 * parseCustomCssSetting(serializeCustomCssSetting(x)) is a stable
 * round-trip.
 */
export function serializeCustomCssSetting(css: unknown): string {
    return sanitizeCustomCss(cssTextFromSetting(css)).css;
}

/**
 * CSS ready to inject as the textContent of the dedicated
 * `<style id="superfission-custom-css">` element: the sanitized CSS,
 * deliberately unscoped (see module header — selectors are NOT
 * prefixed with `.sf-custom-scope`, so global appearance rules such as
 * `body { ... }` work as users expect). Empty input yields "".
 */
export function wrapScopedCss(css: unknown): string {
    return sanitizeCustomCss(cssTextFromSetting(css)).css;
}

/** Alias for wrapScopedCss under a name that states the unscoped contract. */
export const prepareCustomCssForStyleElement: typeof wrapScopedCss = wrapScopedCss;
