/**
 * Local request filtering for Shields. All inputs (including timestamps) come
 * from the caller. No storage, network, DOM, generated regexes or live lists.
 *
 * A domain covers itself and its children, on a DNS label boundary. There is
 * no Public Suffix List: siblings are third-party, and settings for e.g.
 * github.io would cover unrelated tenants. This is not an origin check.
 */
export const MAX_SHIELD_RULES = 10000;
export const MAX_SHIELD_RULE_LENGTH = 256;
export const MAX_SHIELD_WILDCARDS = 8;
export const MAX_SHIELDS_SITES = 500;
export const MAX_SHIELD_BLOCKS = 1000;
export const MAX_SHIELD_BLOCKS_PER_HOST = 100;
export const MAX_SHIELD_TOP_HOSTS = 10;

/** `raw` is the normalized filter including any @@, || and ^ markers. */
export interface ShieldRule {
    readonly raw: string;
    readonly allow: boolean;
    readonly domain: string | null;
    readonly pattern: string;
    readonly separator: boolean;
}

export interface SiteShieldsSettings {
    host: string;
    enabled: boolean;
    blockAds: boolean;
    blockTrackers: boolean;
}

export type ShieldReason = "ad" | "tracker";

export interface ShieldsRequest {
    documentHost?: string;
    type?: "document" | "subresource";
    /** A resolved policy, or a list to resolve against documentHost. */
    settings?: Partial<SiteShieldsSettings> | readonly SiteShieldsSettings[];
    adRules?: readonly ShieldRule[];
    trackerRules?: readonly ShieldRule[];
}

export interface ShieldsDecision {
    blocked: boolean;
    reason: ShieldReason | null;
    rule: ShieldRule | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Hostname only, never extract a site key from a URL, port or userinfo.
 * Require DNS labels (including punycode) or bracketed IPv6. Drop one root
 * dot. Let URL canonicalize IDNs and IP literals just as for requests.
 */
function normalizeHost(value: unknown): string {
    if (typeof value !== "string" || value.length > 512) return "";
    const input = value.trim().toLowerCase();
    if (!input || /[\s\u0000-\u001f\u007f/\\@%?#]/.test(input)) return "";
    if (input.includes(":") && !/^\[[a-f0-9:.]+\]$/.test(input)) return "";
    try {
        // Most requests and retained counters already have ASCII DNS names.
        // Avoid reparsing these as URLs on every settings/counters lookup.
        const simple = /^[a-z0-9.-]*[a-z-]\.?$/.test(input) && !input.includes("xn--");
        const host = (simple ? input : new URL(`https://${input}`).hostname).replace(/\.$/, "");
        if (host.startsWith("[")) return host;
        if (host.length > 253) return "";
        return host
            .split(".")
            .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
            ? host
            : "";
    } catch {
        return "";
    }
}

function within(host: string, parent: string): boolean {
    return !!parent && (host === parent || host.endsWith(`.${parent}`));
}

function limit(value: unknown, ceiling: number): number {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.max(0, Math.min(ceiling, Math.floor(value)))
        : ceiling;
}

function parseLine(line: string): ShieldRule | null {
    const allow = line.startsWith("@@");
    const body = allow ? line.slice(2) : line;
    if (
        !body ||
        body.startsWith("!") ||
        body.startsWith("@@") ||
        /[\s\u0000-\u001f\u007f#$]/.test(body)
    )
        return null;
    const anchored = body.startsWith("||");
    const separator = body.endsWith("^");
    const pattern = body.slice(anchored ? 2 : 0, separator ? -1 : undefined);
    if (!pattern || /[|^]/.test(pattern)) return null;
    if (anchored) {
        const domain = normalizeHost(pattern);
        if (!domain || !separator) return null;
        return {
            raw: `${allow ? "@@" : ""}||${domain}^`,
            allow,
            domain,
            pattern: domain,
            separator
        };
    }
    if (pattern.startsWith("/") && pattern.endsWith("/")) return null;
    const parts = pattern.split("*");
    if (parts.length > MAX_SHIELD_WILDCARDS + 1 || !parts.some(Boolean)) return null;
    return { raw: line, allow, domain: null, pattern, separator };
}

/**
 * ABP-lite, one rule per line. Ignore ! comments, # cosmetics, $ options,
 * /regex/ (including ambiguous slash-delimited paths), unsupported anchors,
 * wildcard-only and oversized rules. Never truncate a filter into a broader
 * one. Only ||literal.host^ anchors are supported; * applies to unanchored
 * URL substrings. Options may lower the hard limits. First duplicate wins;
 * a block and its exception are distinct. Scan lazily even for large lists.
 */
export function parseShieldRules(
    text: unknown,
    options?: { maxRules?: number; maxLength?: number }
): ShieldRule[] {
    if (typeof text !== "string") return [];
    const count = limit(options?.maxRules, MAX_SHIELD_RULES);
    const length = limit(options?.maxLength, MAX_SHIELD_RULE_LENGTH);
    const rules: ShieldRule[] = [];
    const seen = new Set<string>();
    for (const [source] of text.matchAll(/[^\r\n]+/g)) {
        if (rules.length >= count) break;
        const line = source.trim();
        if (line.length > length || line.startsWith("!")) continue;
        const rule = parseLine(line.toLowerCase());
        if (!rule || rule.raw.length > length || seen.has(rule.raw)) continue;
        seen.add(rule.raw);
        rules.push(Object.freeze(rule));
    }
    return rules;
}

/** Small static starter lists. An explicit list (even []) replaces its default. */
export const DEFAULT_AD_RULES: readonly ShieldRule[] = Object.freeze(
    parseShieldRules(`
||doubleclick.net^
||googlesyndication.com^
||googleadservices.com^
||amazon-adsystem.com^
||adnxs.com^
||pubmatic.com^
||rubiconproject.com^
||ads.yahoo.com^
`)
);

export const DEFAULT_TRACKER_RULES: readonly ShieldRule[] = Object.freeze(
    parseShieldRules(`
||google-analytics.com^
||scorecardresearch.com^
||quantserve.com^
||hotjar.com^
||clarity.ms^
||bat.bing.com^
||snap.licdn.com^
||api.segment.io^
`)
);

type Policy = Omit<SiteShieldsSettings, "host">;
const defaults: Policy = { enabled: true, blockAds: true, blockTrackers: true };

function policy(value: unknown, fallback: Policy = defaults): Policy {
    const fields = isRecord(value) ? value : {};
    return {
        enabled: typeof fields.enabled === "boolean" ? fields.enabled : fallback.enabled,
        blockAds: typeof fields.blockAds === "boolean" ? fields.blockAds : fallback.blockAds,
        blockTrackers:
            typeof fields.blockTrackers === "boolean"
                ? fields.blockTrackers
                : fallback.blockTrackers
    };
}

/**
 * Accept a JSON string or decoded array (also {settings: [...]}). Keep the
 * first valid entry per host, in order, up to MAX_SHIELDS_SITES. Only literal
 * false disables a protection; malformed fields revert to the on defaults.
 */
export function parseShieldsSettings(raw: unknown): SiteShieldsSettings[] {
    let value = raw;
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return [];
        }
    }
    if (isRecord(value)) value = value.settings;
    if (!Array.isArray(value)) return [];
    const result: SiteShieldsSettings[] = [];
    const seen = new Set<string>();
    for (const entry of value) {
        if (result.length >= MAX_SHIELDS_SITES) break;
        if (!isRecord(entry)) continue;
        const host = normalizeHost(entry.host);
        if (!host || seen.has(host)) continue;
        seen.add(host);
        result.push({ host, ...policy(entry) });
    }
    return result;
}

/** Store only canonical keys and the three boolean switches. */
export function serializeShieldsSettings(list: readonly SiteShieldsSettings[]): string {
    return JSON.stringify(parseShieldsSettings(list));
}

function resolveSite(list: readonly SiteShieldsSettings[], host: string): SiteShieldsSettings {
    let best: SiteShieldsSettings | undefined;
    for (const entry of list) {
        if (entry.host.length > (best?.host.length ?? 0) && within(host, entry.host)) best = entry;
    }
    return best ?? { host, ...defaults };
}

/** Return the most specific matching entry (including its host), or all-on
 * defaults for the requested host. Invalid hosts yield defaults with host "". */
export function getShieldsSettingsForHost(
    list: readonly SiteShieldsSettings[],
    host: unknown
): SiteShieldsSettings {
    return resolveSite(parseShieldsSettings(list), normalizeHost(host));
}

/**
 * A new child entry starts from its inherited switches. Edits move to the
 * front, so overflow drops the least recently written entry. Invalid hosts
 * leave the sanitized copy alone; a patch cannot change the host key.
 */
export function setShieldsSettings(
    list: readonly SiteShieldsSettings[],
    host: unknown,
    patch: Partial<Policy>
): SiteShieldsSettings[] {
    const entries = parseShieldsSettings(list);
    const key = normalizeHost(host);
    if (!key) return entries;
    const updated = { host: key, ...policy(patch, resolveSite(entries, key)) };
    return [updated, ...entries.filter((entry) => entry.host !== key)].slice(0, MAX_SHIELDS_SITES);
}

interface Target {
    host: string;
    href: string;
}

/** Only absolute, credential-free HTTP(S) requests. Fragments stay local. */
function targetOf(raw: unknown): Target | null {
    if (typeof raw !== "string" || raw.length > 4096 || !/^https?:\/\//i.test(raw.trim()))
        return null;
    try {
        const url = new URL(raw);
        if (url.username || url.password) return null;
        const host = normalizeHost(url.hostname);
        if (!host) return null;
        url.hostname = host;
        url.hash = "";
        return { host, href: url.href.toLowerCase() };
    } catch {
        return null;
    }
}

/**
 * Find literal pieces in order. Taking each earliest match leaves the most
 * room for later pieces, so no backtracking is needed. Only the last piece
 * may need another occurrence: ^ requires end-of-URL or an ABP separator
 * (anything except letters, digits, _, -, . and %). A trailing * can always
 * consume the rest of the URL to satisfy ^.
 */
function matches(target: Target, rule: ShieldRule): boolean {
    if (rule.domain !== null)
        return typeof rule.domain === "string" && within(target.host, rule.domain);
    const pattern = rule.pattern;
    if (typeof pattern !== "string" || !pattern || pattern.length > MAX_SHIELD_RULE_LENGTH)
        return false;
    if (!rule.separator && !pattern.includes("*")) return target.href.includes(pattern);
    const parts = pattern.split("*");
    if (parts.length > MAX_SHIELD_WILDCARDS + 1 || !parts.some(Boolean)) return false;
    let cursor = 0;
    for (const [index, part] of parts.entries()) {
        if (!part) continue;
        const last = index === parts.length - 1;
        let start = target.href.indexOf(part, cursor);
        while (start !== -1) {
            cursor = start + part.length;
            if (
                !last ||
                !rule.separator ||
                cursor === target.href.length ||
                !/[a-z0-9_.%-]/.test(target.href[cursor])
            )
                break;
            start = target.href.indexOf(part, start + 1);
        }
        if (start === -1) return false;
    }
    return true;
}

function firstMatch(target: Target, rules: readonly ShieldRule[]): ShieldRule | null {
    if (!Array.isArray(rules)) return null;
    let block: ShieldRule | null = null;
    for (const rule of rules) {
        if (typeof rule?.allow !== "boolean" || (block && !rule.allow) || !matches(target, rule))
            continue;
        if (rule.allow) return rule;
        block = rule;
    }
    return block;
}

/** Return the first matching exception, otherwise the first matching block. */
export function matchShieldRule(rawUrl: unknown, rules: readonly ShieldRule[]): ShieldRule | null {
    const target = targetOf(rawUrl);
    return target ? firstMatch(target, rules) : null;
}

/**
 * Omitted type means subresource; without a usable documentHost we cannot
 * infer first-party status. A resolved settings object applies directly.
 * Exceptions in either supplied list always win, even if its block category
 * is off. Return that exception for inspection; other passes have rule null.
 * When both categories block a request, attribute it once, to ads.
 */
export function matchShields(rawUrl: unknown, request: ShieldsRequest = {}): ShieldsDecision {
    const pass: ShieldsDecision = { blocked: false, reason: null, rule: null };
    if (!request || request.type === "document") return pass;
    const target = targetOf(rawUrl);
    if (!target) return pass;
    const doc = normalizeHost(request.documentHost);
    if (target.host === doc) return pass;
    const settings = Array.isArray(request.settings)
        ? getShieldsSettingsForHost(request.settings, doc)
        : policy(request.settings);
    if (!settings.enabled) return pass;
    const ad = firstMatch(target, request.adRules ?? DEFAULT_AD_RULES);
    if (ad?.allow) return { ...pass, rule: ad };
    const tracker = firstMatch(target, request.trackerRules ?? DEFAULT_TRACKER_RULES);
    if (tracker?.allow) return { ...pass, rule: tracker };
    if (settings.blockAds && ad) return { blocked: true, reason: "ad", rule: ad };
    if (settings.blockTrackers && tracker && !within(target.host, doc)) {
        return { blocked: true, reason: "tracker", rule: tracker };
    }
    return pass;
}

export interface ShieldBlock {
    host: string;
    reason: ShieldReason;
    at: number;
}

export interface ShieldsState {
    /** Newest first by insertion order, not by the caller's clock. */
    blocks: readonly ShieldBlock[];
}

export interface ShieldsSummary {
    total: number;
    ads: number;
    trackers: number;
    topHosts: { host: string; count: number }[];
}

/** Start an empty report. Only hostnames, reasons and timestamps are retained. */
export function createShieldsState(): ShieldsState {
    return { blocks: [] };
}

/** Repair decoded state and enforce both retention limits, newest first. */
function retainedBlocks(state: ShieldsState, latest?: ShieldBlock): ShieldBlock[] {
    const blocks: ShieldBlock[] = [];
    const counts = new Map<string, number>();
    const previous = Array.isArray(state?.blocks) ? state.blocks : [];
    // Limit work even if storage contains a huge array of malformed events.
    for (let i = latest ? -1 : 0; i < Math.min(previous.length, MAX_SHIELD_BLOCKS); i++) {
        if (blocks.length >= MAX_SHIELD_BLOCKS) break;
        const event = i === -1 ? latest : previous[i];
        if (event?.reason !== "ad" && event?.reason !== "tracker") continue;
        const host = normalizeHost(event.host);
        if (!host) continue;
        const count = counts.get(host) ?? 0;
        if (count >= MAX_SHIELD_BLOCKS_PER_HOST) continue;
        counts.set(host, count + 1);
        const at = Number.isFinite(event.at) && event.at >= 0 ? Math.floor(event.at) : 0;
        blocks.push({ host, reason: event.reason, at });
    }
    return blocks;
}

/**
 * Record a blocked resource's hostname, not its URL. Missing/invalid `now`
 * becomes 0, keeping replay deterministic. A noisy host displaces its own
 * oldest block before it can displace another host's history.
 */
export function recordShieldBlock(
    state: ShieldsState,
    event: { host: string; reason: ShieldReason; now?: number }
): ShieldsState {
    const latest = event && { host: event.host, reason: event.reason, at: event.now ?? 0 };
    return { blocks: retainedBlocks(state, latest) };
}

/** Clear the report without affecting readers of the old snapshot. */
export function resetShieldsCounters(_state: ShieldsState): ShieldsState {
    return createShieldsState();
}

/** Totals cover the retained window. Rank hosts by count, then by ASCII name. */
export function summarizeShields(state: ShieldsState): ShieldsSummary {
    const blocks = retainedBlocks(state);
    const counts = new Map<string, number>();
    let ads = 0;
    for (const { host, reason } of blocks) {
        if (reason === "ad") ads++;
        counts.set(host, (counts.get(host) ?? 0) + 1);
    }
    const topHosts = Array.from(counts, ([host, count]) => ({ host, count }))
        .sort((a, b) => b.count - a.count || (a.host < b.host ? -1 : a.host > b.host ? 1 : 0))
        .slice(0, MAX_SHIELD_TOP_HOSTS);
    return { total: blocks.length, ads, trackers: blocks.length - ads, topHosts };
}
