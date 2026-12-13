/**
 * Feed reader data model. All operations are pure: callers own fetching,
 * storage, timestamps and rendering. Feed text is for display as text, never
 * as trusted HTML. The XML reader handles the subset used by RSS, Atom and
 * OPML without a browser DOM, DTD expansion or external resource loads.
 */
import { decodeHTMLStrict, escapeUTF8 } from "entities";

const MAX_FEED_BYTES = 500 * 1024;
const MAX_ITEMS = 200;
const MAX_STORED_ITEMS = 300;
const MAX_SUBSCRIPTIONS = 200;
const MAX_TITLE = 300;
const MAX_SUMMARY = 2000;
const MAX_LINK = 2048;

export interface FeedItem {
    id: string;
    title: string;
    link: string;
    summary: string;
    publishedAt: number;
    author?: string;
}

export interface ParsedFeed {
    title: string;
    siteUrl?: string;
    items: FeedItem[];
}

export interface FeedSubscription {
    id: string;
    url: string;
    title: string;
    folder?: string;
    addedAt: number;
}

export type FeedReadState = Record<string, { read: string[]; starred: string[] }>;

export interface MergedFeedItem extends FeedItem {
    read: boolean;
    starred: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function fromStorage(raw: unknown): unknown {
    if (typeof raw !== "string") return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

// Keep labels safe to export as XML 1.0, including after a length cut
// between the halves of a surrogate pair.
function label(value: unknown, limit = MAX_TITLE): string {
    if (typeof value !== "string") return "";
    return value
        .replace(/[\s\u0000-\u001f\ufffe\uffff]+/gu, " ")
        .trim()
        .slice(0, limit)
        .replace(/[\ud800-\udfff]/gu, "")
        .trimEnd();
}

function webUrl(value: unknown): URL | null {
    if (typeof value !== "string" || value.length > MAX_LINK) return null;
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        return url.username || url.password || url.href.length > MAX_LINK ? null : url;
    } catch {
        return null;
    }
}

// FNV-1a over UTF-16 code units. A stable fallback key, not a secret.
function hash(value: string): string {
    let result = 2166136261;
    for (let i = 0; i < value.length; i++) {
        result = Math.imul(result ^ value.charCodeAt(i), 16777619);
    }
    return (result >>> 0).toString(36);
}

/**
 * Reduce HTML to at most 2000 characters of single-line text. Drop raw
 * script/style contents (including an unterminated block) before decoding
 * character references so e.g. `&lt;3` remains visible.
 */
export function stripFeedHtml(value: unknown): string {
    if (typeof value !== "string") return "";
    const text = value
        .slice(0, MAX_FEED_BYTES)
        .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
        .replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
        .replace(/<\/?[a-z!](?:[^<>"']|"[^"<]*"|'[^'<]*')*>/gi, " ");
    return label(decodeHTMLStrict(text), MAX_SUMMARY);
}

interface XmlNode {
    name: string;
    attributes: Record<string, string>;
    children: XmlNode[];
    text: string;
}

function localName(name: string): string {
    return name.slice(name.lastIndexOf(":") + 1).toLowerCase();
}

/**
 * Scan once with an explicit, depth-limited stack. Match quoted attributes
 * before `>` and consume comments and CDATA as single tokens; in particular
 * a literal `</item>` in a description cannot terminate the real item.
 * Only root/direct child relationships are consulted by the feed reader.
 */
function readXml(input: unknown, maxBytes: number): XmlNode | undefined {
    if (typeof input !== "string" || input.length > maxBytes) return;
    if (new TextEncoder().encode(input).length > maxBytes) return;
    const document: XmlNode = { name: "", attributes: {}, children: [], text: "" };
    const stack = [document];
    let nodes = 0;
    const token =
        /[^<]+|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w.:-]+)(?=[\s/>])(?:[^<>"']|"[^"<]*"|'[^'<]*')*>/y;
    let offset = 0;
    while (offset < input.length) {
        const match = token.exec(input);
        if (!match) return;
        offset = token.lastIndex;
        const [raw, closing, qualified] = match;
        const parent = stack[stack.length - 1];
        if (raw[0] !== "<") {
            parent.text += decodeHTMLStrict(raw);
        } else if (raw.startsWith("<![CDATA[")) {
            parent.text += raw.slice(9, -3);
        } else if (qualified) {
            const name = localName(qualified);
            if (closing) {
                if (stack.length === 1 || parent.name !== name) return;
                stack.pop();
                if (name !== "script" && name !== "style") {
                    stack[stack.length - 1].text += ` ${parent.text} `;
                }
            } else {
                if (stack.length > 64 || ++nodes > 50000) return;
                const attributes: Record<string, string> = Object.create(null);
                for (const attr of raw.matchAll(/\s([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
                    attributes[localName(attr[1])] = decodeHTMLStrict(attr[2] ?? attr[3]).trim();
                }
                const child: XmlNode = { name, attributes, children: [], text: "" };
                parent.children.push(child);
                if (/\/\s*>$/.test(raw)) parent.text += " ";
                else stack.push(child);
            }
        }
    }
    if (stack.length !== 1 || document.children.length !== 1) return;
    return document.children[0];
}

function field(node: XmlNode, ...names: string[]): string {
    for (const name of names) {
        const text = node.children.find((child) => child.name === name)?.text.trim();
        if (text) return text;
    }
    return "";
}

// Plain-text XML titles may contain literal angle brackets. Only Atom's
// HTML text construct explicitly asks for another pass over markup.
function feedTitle(node: XmlNode): string {
    const title = node.children.find((child) => child.name === "title");
    if (!title) return "";
    return label(
        title.attributes.type === "html" ? stripFeedHtml(title.text) : decodeHTMLStrict(title.text)
    );
}

// Atom defaults to rel="alternate". Self, enclosure and other relations
// point at resources other than the page a reader wants to open.
function pageLink(node: XmlNode): string {
    for (const { name, attributes, text } of node.children) {
        if (name !== "link") continue;
        if (attributes.rel && attributes.rel.toLowerCase() !== "alternate") continue;
        const href = attributes.href || text.trim();
        if (webUrl(href)) return href;
    }
    return "";
}

function parseItem(node: XmlNode): FeedItem | null {
    const title = feedTitle(node);
    const link = pageLink(node);
    const summary = stripFeedHtml(field(node, "summary", "description", "encoded", "content"));
    const guid = field(node, "guid", "id").slice(0, MAX_LINK);
    if (!title && !link && !summary && !guid) return null;
    const date = field(node, "pubdate", "published", "updated", "date");
    const publishedAt = Date.parse(date) || 0;
    const id = guid || link || `item_${hash(`${title}\n${date}`)}`;
    const authorNode = node.children.find((child) => child.name === "author");
    const author = label(
        (authorNode && field(authorNode, "name")) || field(node, "author", "creator")
    );
    return { id, title, link, summary, publishedAt, ...(author && { author }) };
}

/**
 * Parse at most 200 items in document order. In RSS 1.0 (RDF) items are
 * siblings of the channel. Missing dates become 0; absent or unsafe links
 * become empty strings. Oversized, malformed or unrelated documents yield
 * an empty feed.
 */
export function parseFeed(xml: unknown): ParsedFeed {
    const empty: ParsedFeed = { title: "", items: [] };
    try {
        const root = readXml(xml, MAX_FEED_BYTES);
        if (!root || !["rss", "channel", "feed", "rdf"].includes(root.name)) return empty;
        const channel =
            root.name === "rss" || root.name === "rdf"
                ? root.children.find((child) => child.name === "channel")
                : root;
        const container = root.name === "rdf" ? root : channel;
        if (!container) return empty;
        const title = channel ? feedTitle(channel) : "";
        const siteUrl = channel ? pageLink(channel) : "";
        const items: FeedItem[] = [];
        const itemName = root.name === "feed" ? "entry" : "item";
        for (const node of container.children) {
            if (node.name !== itemName) continue;
            const item = parseItem(node);
            if (item) items.push(item);
            if (items.length === MAX_ITEMS) break;
        }
        return { title, ...(siteUrl && { siteUrl }), items };
    } catch {
        return empty;
    }
}

function feedKey(value: unknown): string {
    if (typeof value !== "string") return "";
    const key = value.trim();
    if (
        key.length > 128 ||
        /[\s\u0000-\u001f]/.test(key) ||
        key in Object.prototype ||
        key === "prototype"
    )
        return "";
    return key;
}

/**
 * Read an array (or `{subscriptions: [...]}`) from JSON or parsed data.
 * Keep the first subscription per canonical credential-free HTTP(S) URL.
 * Derive missing or conflicting ids from the URL so an import is repeatable.
 * Missing timestamps are 0; callers can stamp newly added feeds themselves.
 */
export function parseSubscriptions(raw: unknown): FeedSubscription[] {
    const value = fromStorage(raw);
    const entries = isRecord(value) ? value.subscriptions : value;
    if (!Array.isArray(entries)) return [];
    const urls = new Set<string>();
    const ids = new Set<string>();
    const result: FeedSubscription[] = [];
    for (const entry of entries) {
        if (!isRecord(entry)) continue;
        const url = webUrl(entry.url);
        if (!url || urls.has(url.href)) continue;
        urls.add(url.href);
        let id = feedKey(entry.id);
        if (!id || ids.has(id)) {
            const base = `feed_${hash(url.href)}`;
            id = base;
            for (let n = 2; ids.has(id); n++) id = `${base}_${n}`;
        }
        ids.add(id);
        const folder = label(entry.folder);
        const addedAt = entry.addedAt;
        result.push({
            id,
            url: url.href,
            title: label(entry.title) || url.hostname,
            ...(folder && { folder }),
            addedAt:
                typeof addedAt === "number" && Number.isFinite(addedAt) && addedAt >= 0
                    ? addedAt
                    : 0
        });
        if (result.length === MAX_SUBSCRIPTIONS) break;
    }
    return result;
}

/** Apply the same URL, id and size rules on write as on read. */
export function serializeSubscriptions(subscriptions: readonly FeedSubscription[]): string {
    return JSON.stringify(parseSubscriptions(subscriptions));
}

function itemIds(raw: unknown): string[] {
    const result = new Set<string>();
    if (Array.isArray(raw)) {
        for (const value of raw) {
            if (typeof value !== "string") continue;
            const id = value.trim();
            if (id && id.length <= MAX_LINK) result.add(id);
            if (result.size === MAX_STORED_ITEMS) break;
        }
    }
    return Array.from(result);
}

/**
 * Sanitize a JSON string or parsed per-feed state. Keep the first 200 feeds
 * and 300 distinct item ids per list, in input order. Read and starred are
 * independent: starring an unread article does not mark it read.
 */
export function parseFeedReadState(raw: unknown): FeedReadState {
    const value = fromStorage(raw);
    const result: FeedReadState = {};
    if (!isRecord(value)) return result;
    let count = 0;
    for (const key of Object.keys(value)) {
        const id = feedKey(key);
        const entry = value[key];
        if (!id || id in result || !isRecord(entry)) continue;
        result[id] = { read: itemIds(entry.read), starred: itemIds(entry.starred) };
        if (++count === MAX_SUBSCRIPTIONS) break;
    }
    return result;
}

/** Persist only valid feed keys and bounded lists of distinct item ids. */
export function serializeFeedReadState(state: FeedReadState): string {
    return JSON.stringify(parseFeedReadState(state));
}

/**
 * Merge one feed without mutating either list or its state. A later date
 * wins an id conflict; on equal dates incoming metadata wins. Map insertion
 * order plus stable sort keeps existing items ahead of new ones on ties.
 * State is authoritative, including when a previously set flag was cleared.
 */
export function mergeFeedItems(
    existing: readonly FeedItem[],
    incoming: readonly FeedItem[],
    state: FeedReadState,
    feedId: string
): MergedFeedItem[] {
    const flags = state?.[feedKey(feedId)];
    const read = new Set(itemIds(flags?.read));
    const starred = new Set(itemIds(flags?.starred));
    const items = new Map<string, FeedItem>();
    for (const list of [existing, incoming]) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
            if (typeof item?.id !== "string" || !item.id.trim()) continue;
            const previous = items.get(item.id);
            const publishedAt = Number.isFinite(item.publishedAt) ? item.publishedAt : 0;
            if (!previous || previous.publishedAt <= publishedAt) {
                items.set(item.id, { ...item, publishedAt });
            }
        }
    }
    return Array.from(items.values())
        .sort((a, b) => b.publishedAt - a.publishedAt)
        .slice(0, MAX_STORED_ITEMS)
        .map((item) => ({ ...item, read: read.has(item.id), starred: starred.has(item.id) }));
}

/**
 * Flatten OPML outlines in document order, keeping the immediate parent
 * label as the folder. Ignore outlines without xmlUrl as subscriptions.
 * Allow space for a full export after escaping all titles and URLs.
 */
export function parseOpml(text: unknown): FeedSubscription[] {
    const root = readXml(text, 4 * 1024 * 1024);
    if (root?.name !== "opml") return [];
    const body = root.children.find((child) => child.name === "body");
    if (!body) return [];
    const entries: { url: string; title: string; folder: string }[] = [];
    function visit(node: XmlNode, folder: string): void {
        for (const child of node.children) {
            if (child.name !== "outline") continue;
            const { xmlurl, title, text } = child.attributes;
            const name = title || text || "";
            if (xmlurl) entries.push({ url: xmlurl, title: name, folder });
            visit(child, name);
        }
    }
    visit(body, "");
    return parseSubscriptions(entries);
}

/**
 * Export standard OPML 2.0. Group adjacent siblings only so re-importing
 * preserves order even for interleaved folders. Local ids, timestamps and
 * reading state are deliberately not part of the interchange format.
 */
export function buildOpml(subscriptions: readonly FeedSubscription[]): string {
    const lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<opml version="2.0">',
        "  <head><title>Subscriptions</title></head>",
        "  <body>"
    ];
    let openFolder: string | undefined;
    for (const { url, title, folder } of parseSubscriptions(subscriptions)) {
        if (folder !== openFolder) {
            if (openFolder) lines.push("    </outline>");
            if (folder) lines.push(`    <outline text="${escapeUTF8(folder)}">`);
            openFolder = folder;
        }
        const name = escapeUTF8(title);
        const indent = folder ? "      " : "    ";
        lines.push(
            `${indent}<outline type="rss" text="${name}" title="${name}" xmlUrl="${escapeUTF8(url)}"/>`
        );
    }
    if (openFolder) lines.push("    </outline>");
    lines.push("  </body>", "</opml>");
    return lines.join("\n");
}
