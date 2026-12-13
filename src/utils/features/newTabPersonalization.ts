/**
 * New-tab page personalization model: greeting/clock/widget settings,
 * a time-of-day greeting, a pure clock formatter, and quick-link tile
 * sanitization. Pure and deterministic: no DOM, storage, or imports.
 * Clock and id sources are injectable (`now` / `id` parameters, or a
 * `{ hours, minutes, seconds }` parts object) so callers and tests never
 * depend on the wall clock. URL sanitization mirrors notes.ts locally
 * (absolute http(s) only, no embedded credentials, 4096-char cap) instead
 * of importing it, keeping this module standalone.
 *
 * Decisions where the shape left room:
 * - Defaults preserve the plain new-tab page: greeting on, clock on,
 *   date/quick-links/recent-tabs/bookmarks widgets on, 12-hour clock,
 *   empty greeting name. Every boolean is repaired from its default
 *   unless the stored value is a literal boolean (`"false"`, `1`, and
 *   `null` all fall back to the default).
 * - The greeting name is a single line: control characters become
 *   spaces, whitespace runs collapse, and the result is capped at
 *   MAX_GREETING_NAME_LENGTH chars. An empty name yields just the
 *   greeting ("Good morning"); a present name is inserted as
 *   "Good morning, Ada".
 * - Greeting buckets (en only; a localized caller can ignore this): hours
 *   0-11 are "Good morning", 12-17 "Good afternoon", and 18-23
 *   "Good evening" (midnight counts as morning in this coarse model).
 *   The hour is truncated and clamped into 0..23; a non-number or
 *   non-finite hour repairs to 0.
 * - `formatClock` defaults to 12-hour without seconds. Each time
 *   component is truncated and clamped (hours 0..23, minutes/seconds
 *   0..59); junk or missing components repair to 0, so an invalid Date
 *   or a null input renders midnight instead of throwing. 12-hour output
 *   is `h:MM AM` with midnight as 12 AM and noon as 12 PM; 24-hour
 *   output zero-pads the hour (`09:05`).
 * - Quick links keep at most MAX_QUICK_LINKS tiles in input order. The
 *   first entry wins per canonical URL; entries without a
 *   credential-free http(s) URL are dropped (bare string entries are
 *   not records and are skipped). A blank/missing title falls back to
 *   the URL hostname (www included). A valid, unused explicit id is
 *   kept; a missing/invalid/duplicate id is replaced with a generated
 *   one instead of dropping the tile.
 * - `sanitizeQuickLinks` id injection: a function is called for each
 *   tile needing a generated id (its sanitized result is used when
 *   valid and unused, otherwise the internal generator takes over); a
 *   string is an id prefix (`<prefix>_1`, `<prefix>_2`, ... per call).
 */

export const MAX_GREETING_NAME_LENGTH = 40;
export const MAX_QUICK_LINKS = 12;
export const MAX_QUICK_LINK_TITLE_LENGTH = 120;
export const MAX_URL_LENGTH = 4096;
export const MAX_ID_LENGTH = 128;

export interface NewTabSettings {
    greetingName: string;
    showGreeting: boolean;
    /** True for a 12-hour clock, false for 24-hour. */
    hour12: boolean;
    showClock: boolean;
    showDate: boolean;
    showQuickLinks: boolean;
    showRecentTabs: boolean;
    showBookmarks: boolean;
}

export const DEFAULT_NEW_TAB_SETTINGS: Readonly<NewTabSettings> = Object.freeze({
    greetingName: "",
    showGreeting: true,
    hour12: true,
    showClock: true,
    showDate: true,
    showQuickLinks: true,
    showRecentTabs: true,
    showBookmarks: true
});

/** Injectable time components for formatClock; missing parts repair to 0. */
export interface ClockParts {
    hours: number;
    minutes?: number;
    seconds?: number;
}

export interface FormatClockOptions {
    /** Default true (12-hour with AM/PM). */
    hour12?: boolean;
    /** Default false. */
    showSeconds?: boolean;
}

export interface QuickLink {
    id: string;
    title: string;
    url: string;
}

/** Id source for sanitizeQuickLinks: a generator function or an id prefix. */
export type QuickLinkIdSource = string | (() => string);

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function resolveNow(now?: number): number {
    if (now === undefined) return Date.now();
    return typeof now === "number" && Number.isFinite(now) && now >= 0 ? now : 0;
}

// Local mirror of the notes.ts/browserData.webUrl rules: string input up
// to 4096 chars, absolute http:/https: URL, no username/password; the
// canonical href is returned (e.g. "https://example.com" -> "https://example.com/").
function sanitizeUrl(value: unknown): string | null {
    if (typeof value !== "string" || value.length > MAX_URL_LENGTH) return null;
    try {
        const url = new URL(value);
        if (
            (url.protocol !== "http:" && url.protocol !== "https:") ||
            url.username ||
            url.password
        ) {
            return null;
        }
        return url.href;
    } catch {
        return null;
    }
}

function sanitizeId(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const id = value.trim();
    if (!id || id.length > MAX_ID_LENGTH) return null;
    if (/[\s\u0000-\u001f\u007f-\u009f]/.test(id)) return null;
    return id;
}

function cleanSingleLine(value: string, maxLength: number): string {
    return value
        .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLength)
        .trimEnd();
}

/** Sanitize a greeting name: single line, whitespace collapsed, capped. */
export function sanitizeGreetingName(value: unknown): string {
    return typeof value === "string" ? cleanSingleLine(value, MAX_GREETING_NAME_LENGTH) : "";
}

function sanitizeBoolean(value: unknown, fallback: boolean): boolean {
    return typeof value === "boolean" ? value : fallback;
}

function sanitizeHour(value: unknown): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return 0;
    return Math.min(23, Math.max(0, Math.trunc(value)));
}

function sanitizeClockComponent(value: unknown, max: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return 0;
    return Math.min(max, Math.max(0, Math.trunc(value)));
}

/**
 * Parse untrusted data into new-tab settings. Accepts an already-parsed
 * value or a JSON string (see serializeNewTabSettings). Non-object /
 * unparseable input yields a fresh copy of the defaults; each boolean
 * keeps a literal stored boolean and otherwise falls back to its
 * default; `greetingName` is sanitized as in sanitizeGreetingName;
 * unknown fields are stripped.
 */
export function parseNewTabSettings(raw: unknown): NewTabSettings {
    let value: unknown = raw;
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return { ...DEFAULT_NEW_TAB_SETTINGS };
        }
    }
    if (!isRecord(value)) return { ...DEFAULT_NEW_TAB_SETTINGS };
    const defaults = DEFAULT_NEW_TAB_SETTINGS;
    return {
        greetingName: sanitizeGreetingName(value.greetingName),
        showGreeting: sanitizeBoolean(value.showGreeting, defaults.showGreeting),
        hour12: sanitizeBoolean(value.hour12, defaults.hour12),
        showClock: sanitizeBoolean(value.showClock, defaults.showClock),
        showDate: sanitizeBoolean(value.showDate, defaults.showDate),
        showQuickLinks: sanitizeBoolean(value.showQuickLinks, defaults.showQuickLinks),
        showRecentTabs: sanitizeBoolean(value.showRecentTabs, defaults.showRecentTabs),
        showBookmarks: sanitizeBoolean(value.showBookmarks, defaults.showBookmarks)
    };
}

/** Serialize by sanitizing first, so storage never holds unsanitized data. */
export function serializeNewTabSettings(settings: unknown): string {
    return JSON.stringify(parseNewTabSettings(settings));
}

/**
 * English time-of-day greeting for an hour: 0-11 "Good morning",
 * 12-17 "Good afternoon", 18-23 "Good evening". The hour is truncated
 * and clamped into 0..23 (a non-number/non-finite hour repairs to 0).
 * A sanitized non-empty `name` is appended: "Good morning, Ada".
 */
export function greetingForHour(hour: number, name?: string): string {
    const h = sanitizeHour(hour);
    const base = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    const cleanName = sanitizeGreetingName(name);
    return cleanName ? `${base}, ${cleanName}` : base;
}

function resolveClockParts(dateLike: Date | ClockParts): Required<ClockParts> {
    if (dateLike instanceof Date) {
        return {
            hours: sanitizeClockComponent(dateLike.getHours(), 23),
            minutes: sanitizeClockComponent(dateLike.getMinutes(), 59),
            seconds: sanitizeClockComponent(dateLike.getSeconds(), 59)
        };
    }
    const record: Record<string, unknown> = isRecord(dateLike) ? dateLike : {};
    return {
        hours: sanitizeClockComponent(record.hours, 23),
        minutes: sanitizeClockComponent(record.minutes, 59),
        seconds: sanitizeClockComponent(record.seconds, 59)
    };
}

function pad2(value: number): string {
    return String(value).padStart(2, "0");
}

/**
 * Format a clock reading from a Date or a `{ hours, minutes, seconds }`
 * parts object (preferred for deterministic callers/tests). Options are
 * `hour12` (default true) and `showSeconds` (default false); a
 * non-boolean option falls back to its default. Components are truncated
 * and clamped, junk repairs to 0. 12-hour output is `h:MM[:SS] AM/PM`
 * (midnight 12 AM, noon 12 PM); 24-hour output is `HH:MM[:SS]`.
 */
export function formatClock(dateLike: Date | ClockParts, options?: FormatClockOptions): string {
    const parts = resolveClockParts(dateLike);
    const record: Record<string, unknown> = isRecord(options) ? options : {};
    const hour12 = sanitizeBoolean(record.hour12, DEFAULT_NEW_TAB_SETTINGS.hour12);
    const showSeconds = sanitizeBoolean(record.showSeconds, false);
    const minutesPart = `:${pad2(parts.minutes)}`;
    const secondsPart = showSeconds ? `:${pad2(parts.seconds)}` : "";
    if (!hour12) {
        return `${pad2(parts.hours)}${minutesPart}${secondsPart}`;
    }
    const period = parts.hours < 12 ? "AM" : "PM";
    const hours12 = parts.hours % 12 === 0 ? 12 : parts.hours % 12;
    return `${hours12}${minutesPart}${secondsPart} ${period}`;
}

function hostnameOf(url: string): string {
    try {
        return new URL(url).hostname || url;
    } catch {
        return url;
    }
}

function sanitizeQuickLinkTitle(value: unknown, url: string): string {
    const cleaned =
        typeof value === "string" ? cleanSingleLine(value, MAX_QUICK_LINK_TITLE_LENGTH) : "";
    return cleaned || cleanSingleLine(hostnameOf(url), MAX_QUICK_LINK_TITLE_LENGTH);
}

let idCounter = 0;

function generateId(now: number): string {
    idCounter += 1;
    const random = Math.random().toString(36).slice(2, 8);
    return `quicklink_${now.toString(36)}_${idCounter.toString(36)}${random}`;
}

/**
 * Sanitize untrusted data into quick-link tiles. Accepts an
 * already-parsed value or a JSON string (see serializeQuickLinks): an
 * array of entries, or an object with a `quickLinks` array. At most
 * MAX_QUICK_LINKS tiles are kept, in input order; the first entry wins
 * per canonical URL; entries that are not objects or have no
 * credential-free http(s) URL are dropped; a blank title falls back to
 * the hostname; a valid unused explicit id is kept and any other id is
 * generated (see the module header for the `id` forms — the resolved
 * `now` only feeds generated ids). Non-array / unparseable input
 * yields []. The input is not mutated.
 */
export function sanitizeQuickLinks(
    raw: unknown,
    now?: number,
    id?: QuickLinkIdSource
): QuickLink[] {
    let value: unknown = raw;
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return [];
        }
    }
    let entries: unknown[] | null = null;
    if (Array.isArray(value)) {
        entries = value;
    } else if (isRecord(value) && Array.isArray(value.quickLinks)) {
        entries = value.quickLinks;
    }
    if (!entries) return [];

    const ts = resolveNow(now);
    const seenUrls = new Set<string>();
    const seenIds = new Set<string>();
    let generatedCount = 0;

    const nextGeneratedId = (): string => {
        if (typeof id === "function") {
            try {
                const candidate = sanitizeId(id());
                if (candidate && !seenIds.has(candidate)) return candidate;
            } catch {
                // A throwing generator falls through to the internal one.
            }
        } else if (typeof id === "string") {
            const prefix = sanitizeId(id);
            if (prefix) {
                let candidate: string | null = null;
                do {
                    generatedCount += 1;
                    candidate = sanitizeId(`${prefix}_${generatedCount}`);
                } while (candidate && seenIds.has(candidate));
                if (candidate) return candidate;
            }
        }
        let candidate = generateId(ts);
        while (seenIds.has(candidate)) candidate = generateId(ts);
        return candidate;
    };

    const links: QuickLink[] = [];
    for (const entry of entries) {
        if (links.length >= MAX_QUICK_LINKS) break;
        if (!isRecord(entry)) continue;
        const url = sanitizeUrl(entry.url);
        if (!url || seenUrls.has(url)) continue;
        seenUrls.add(url);
        const explicitId = sanitizeId(entry.id);
        const linkId = explicitId && !seenIds.has(explicitId) ? explicitId : nextGeneratedId();
        seenIds.add(linkId);
        links.push({
            id: linkId,
            title: sanitizeQuickLinkTitle(entry.title, url),
            url
        });
    }
    return links;
}

/** Parse quick links; same sanitization as sanitizeQuickLinks. */
export function parseQuickLinks(raw: unknown, now?: number, id?: QuickLinkIdSource): QuickLink[] {
    return sanitizeQuickLinks(raw, now, id);
}

/** Serialize by sanitizing first, so storage never holds unsanitized data. */
export function serializeQuickLinks(links: unknown): string {
    return JSON.stringify(sanitizeQuickLinks(links));
}
