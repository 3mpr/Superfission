/**
 * Minimal, injection-proof Markdown subset for AI chat messages (the HTML
 * string is assigned via `innerHTML` by the caller). Pure and deterministic:
 * no DOM, storage, or imports.
 *
 * Security model: user text can never become markup. Fenced code is extracted
 * first, escaped, and replaced by an alphanumeric placeholder; the remaining
 * text is HTML-escaped (& < >) and only then are inline/block transforms
 * applied, so no raw HTML, attribute, or script from the input can survive.
 * Inline code, links, and image syntax are likewise placeholdered before
 * emphasis runs, so emphasis can never corrupt a code span or an href, and
 * code content can never break out of its element. `href`/`data-lang`
 * attribute values are built from validated tokens and attribute-escaped.
 *
 * Decisions where the shape left room:
 * - Headings map # -> h3, ## -> h4, ### -> h5, #### and beyond -> h6 (capped;
 *   h1/h2 are reserved for the surrounding page). `#NoSpace` is a paragraph.
 * - Lists are flat (no nesting); ordered lists ignore the starting number
 *   (`<ol>` carries no `start` attribute). Blockquotes group consecutive
 *   `>` lines and join them with `<br>` (no inner `<p>`).
 * - A single newline inside a paragraph becomes `<br>`; a blank line starts
 *   a new paragraph. Unclosed fences and unbalanced inline markers degrade
 *   to literal text, as do double-backtick code spans and setext headings,
 *   which are not supported.
 * - Fenced-code languages must match `[a-z0-9-]{1,20}` after lowercasing
 *   (first info-string token); anything else omits `data-lang` entirely.
 *   `extractChatCodeBlocks` reports that sanitized language, or "".
 * - Links are accepted only for credential-free http(s) URLs with a host
 *   and for `mailto:` addresses containing `@` (the target ends at the
 *   first `)`); any other scheme (javascript:, data:, protocol-relative,
 *   relative, ...) renders the original markdown literally. URLs are
 *   entity-decoded from the escaped text, validated, then
 *   attribute-escaped for the href.
 * - No images and no tables: image markdown and table lines render as
 *   literal (escaped) text. Raw HTML always renders as literal text.
 * - Non-string input renders as "" (extracts as []); string input is
 *   truncated to MAX_MARKDOWN_INPUT_LENGTH chars (no ellipsis is added),
 *   CRLF/CR normalize to LF, and control characters other than tab/newline
 *   become spaces.
 *
 * Class-name contract (for the caller's stylesheet / copy-code affordance):
 * - fenced code: `<pre class="ai-code" data-lang="..."><code>`, with
 *   `data-lang` omitted when there is no valid language;
 * - inline code: `<code class="ai-md-code">`;
 * - headings: `<h3>`..`<h6>` with `class="ai-md-h"`;
 * - all other emitted elements (p, ul, ol, li, blockquote, hr, strong, em,
 *   a) intentionally carry no class; links always carry
 *   `rel="noopener noreferrer nofollow"`.
 */

export const MAX_MARKDOWN_INPUT_LENGTH = 100_000;

/** One closed fenced code block, as recovered from raw chat Markdown. */
export interface ChatCodeBlock {
    language: string;
    code: string;
}

const MAX_LINK_URL_LENGTH = 4096;
const MAX_LINK_TEXT_LENGTH = 1000;
const MAX_INLINE_SPAN_LENGTH = 10000;

const CODE_FENCE_OPEN_RE = /^[ \t]{0,3}```([^`]*)$/;
const CODE_FENCE_CLOSE_RE = /^[ \t]{0,3}```[ \t]*$/;

/** Non-string input is ""; strings are capped, LF-normalized, control-cleaned. */
function normalizeInput(input: unknown): string {
    if (typeof input !== "string") return "";
    return input
        .slice(0, MAX_MARKDOWN_INPUT_LENGTH)
        .replace(/\r\n?/g, "\n")
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ");
}

/**
 * Escape text-node content. Quotes are left alone: they are inert inside an
 * element body, and keeping them literal preserves the visible text exactly.
 */
function escapeHtmlText(text: string): string {
    return text.replace(/[&<>]/g, (ch) => (ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : "&gt;"));
}

/** Escape a value placed inside a double-quoted attribute. */
function escapeHtmlAttribute(text: string): string {
    const entities: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    };
    return text.replace(/[&<>"']/g, (ch) => entities[ch]);
}

/**
 * Undo escapeHtmlText (ampersand last, so "&amp;lt;" stays the literal text
 * "&lt;"). Used to recover the raw URL from escaped text before validating
 * and attribute-escaping it for the href.
 */
function decodeEscapedHtml(text: string): string {
    return text
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&");
}

/** Lowercased language token, kept only when it is a safe [a-z0-9-]{1,20}. */
function sanitizeCodeLanguage(token: string): string {
    const language = token.toLowerCase();
    return /^[a-z0-9-]{1,20}$/.test(language) ? language : "";
}

/**
 * A placeholder prefix guaranteed absent from `text`, so placeholders of any
 * index built on it cannot collide with user content. Alphanumeric only, so
 * inline emphasis markers can never match inside a placeholder.
 */
function makePlaceholderBase(text: string, prefix: string): string {
    let base = prefix;
    while (text.includes(base)) base += "Z";
    return base;
}

interface ParsedFences {
    blocks: ChatCodeBlock[];
    /** Placeholder line -> rendered (escaped) `<pre>` HTML. */
    htmlByPlaceholder: Map<string, string>;
    /** Input text with each closed fence replaced by its placeholder line. */
    text: string;
}

/**
 * Extract closed fenced code blocks line-by-line. An opening fence with no
 * closing fence is not a block: its lines stay in the text and render
 * literally. Code is returned raw (unescaped) here; escaping happens only
 * when the block is rendered to HTML.
 */
function parseFencedCodeBlocks(text: string): ParsedFences {
    const blocks: ChatCodeBlock[] = [];
    const htmlByPlaceholder = new Map<string, string>();
    if (!text.includes("```")) return { blocks, htmlByPlaceholder, text };

    const base = makePlaceholderBase(text, "ZZAICODEBLOCKZZ");
    const lines = text.split("\n");
    const outLines: string[] = [];
    let index = 0;
    while (index < lines.length) {
        const opening = lines[index].match(CODE_FENCE_OPEN_RE);
        if (!opening) {
            outLines.push(lines[index]);
            index += 1;
            continue;
        }
        let closing = -1;
        for (let j = index + 1; j < lines.length; j += 1) {
            if (CODE_FENCE_CLOSE_RE.test(lines[j])) {
                closing = j;
                break;
            }
        }
        if (closing === -1) {
            outLines.push(lines[index]);
            index += 1;
            continue;
        }
        const info = opening[1].trim();
        const language = sanitizeCodeLanguage(info ? info.split(/\s+/)[0] : "");
        const code = lines.slice(index + 1, closing).join("\n");
        const block: ChatCodeBlock = { language, code };
        blocks.push(block);
        const placeholder = `${base}${blocks.length - 1}ZZ`;
        const langAttr = language ? ` data-lang="${escapeHtmlAttribute(language)}"` : "";
        htmlByPlaceholder.set(
            placeholder,
            `<pre class="ai-code"${langAttr}><code>${escapeHtmlText(code)}</code></pre>`
        );
        outLines.push(placeholder);
        index = closing + 1;
    }
    return { blocks, htmlByPlaceholder, text: outLines.join("\n") };
}

/**
 * Accept only http:// and https:// URLs with a non-empty, credential-free
 * authority, and mailto: addresses containing "@". Everything else
 * (javascript:, data:, vbscript:, protocol-relative, relative, ...) fails.
 * The URL has already been entity-decoded and is checked before escaping.
 */
function isAllowedLinkUrl(url: string): boolean {
    if (!url || url.length > MAX_LINK_URL_LENGTH) return false;
    if (/[\s<>`\\]/.test(url) || /[\u0000-\u001f\u007f-\u009f]/.test(url)) return false;
    const lower = url.toLowerCase();
    if (lower.startsWith("mailto:")) {
        const address = url.slice("mailto:".length).split("?")[0];
        return /^[^\s@/?#]+@[^\s@/?#]+$/.test(address);
    }
    let authorityStart = -1;
    if (lower.startsWith("https://")) authorityStart = "https://".length;
    else if (lower.startsWith("http://")) authorityStart = "http://".length;
    if (authorityStart === -1) return false;
    const authority = url.slice(authorityStart).split(/[/?#]/)[0];
    if (!authority || authority.includes("@")) return false;
    return authority.split(":")[0].length > 0;
}

/** Whitespace-edged or empty emphasis content stays literal (e.g. "2 * 3 * 4"). */
function isPlainEmphasisContent(content: string): boolean {
    return content.trim().length > 0 && !/^\s/.test(content) && !/\s$/.test(content);
}

/**
 * Bold (**), then asterisk italic (*), then underscore italic (_ with word
 * boundaries on both sides, so snake_case never italicizes). Unbalanced or
 * whitespace-edged markers are left as literal text.
 */
function renderEmphasis(text: string): string {
    // ***both*** first, then **bold** (content may hold single-asterisk
    // italics, but not a closing **), so nesting in either direction works.
    let out = text.replace(/\*\*\*([^*]{1,10000}?)\*\*\*/g, (match, content: string) =>
        isPlainEmphasisContent(content) ? `<em><strong>${content}</strong></em>` : match
    );
    out = out.replace(/\*\*((?:[^*]|\*(?!\*)){1,10000}?)\*\*/g, (match, content: string) =>
        isPlainEmphasisContent(content) ? `<strong>${content}</strong>` : match
    );
    out = out.replace(/\*([^*\n]{1,10000}?)\*/g, (match, content: string) =>
        isPlainEmphasisContent(content) ? `<em>${content}</em>` : match
    );
    out = out.replace(
        /_([^_\n]{1,10000}?)_(?=[^A-Za-z0-9_]|$)/g,
        (match, content: string, offset: number, whole: string) => {
            const before = offset > 0 ? whole[offset - 1] : "";
            if (/[A-Za-z0-9_]/.test(before)) return match;
            return isPlainEmphasisContent(content) ? `<em>${content}</em>` : match;
        }
    );
    return out;
}

/**
 * Inline transforms for one already-escaped line. Inline code spans are
 * extracted first (their content is never transformed), then image syntax
 * (kept literal: no images), then links (validated, placeholdered so
 * emphasis cannot corrupt the href; link text itself gets emphasis), then
 * emphasis on what remains. All placeholders are restored before returning.
 */
function renderInline(escapedLine: string): string {
    let text = escapedLine;

    const codeBase = makePlaceholderBase(text, "ZZAIINLINECODEZZ");
    const codeHtml: string[] = [];
    text = text.replace(/`([^`\n]{1,10000})`/g, (_match, code: string) => {
        const token = `${codeBase}${codeHtml.length}ZZ`;
        codeHtml.push(`<code class="ai-md-code">${code}</code>`);
        return token;
    });

    const imageBase = makePlaceholderBase(text, "ZZAIIMAGETOKENZZ");
    const imageLiteral: string[] = [];
    text = text.replace(
        new RegExp(
            `!\\[([^\\]\\n]{0,${MAX_LINK_TEXT_LENGTH}})\\]\\(([^)\\s]{1,${MAX_LINK_URL_LENGTH}})\\)`,
            "g"
        ),
        (match) => {
            const token = `${imageBase}${imageLiteral.length}ZZ`;
            imageLiteral.push(match);
            return token;
        }
    );

    const linkBase = makePlaceholderBase(text, "ZZAILINKTOKENZZ");
    const linkHtml: string[] = [];
    text = text.replace(
        new RegExp(
            `\\[([^\\]\\n]{1,${MAX_LINK_TEXT_LENGTH}})\\]\\(([^)\\s]{1,${MAX_LINK_URL_LENGTH}})\\)`,
            "g"
        ),
        (match, linkText: string, rawUrl: string, offset: number, whole: string) => {
            if (offset > 0 && whole[offset - 1] === "!") return match;
            const url = decodeEscapedHtml(rawUrl).trim();
            if (!isAllowedLinkUrl(url)) return match;
            const token = `${linkBase}${linkHtml.length}ZZ`;
            linkHtml.push(
                `<a href="${escapeHtmlAttribute(url)}" rel="noopener noreferrer nofollow">${renderEmphasis(linkText)}</a>`
            );
            return token;
        }
    );

    text = renderEmphasis(text);

    // Links first: a stored link may contain code/image placeholders, which
    // are only resolvable once the link HTML is back in the string.
    linkHtml.forEach((html, i) => {
        text = text.split(`${linkBase}${i}ZZ`).join(html);
    });
    imageLiteral.forEach((literal, i) => {
        text = text.split(`${imageBase}${i}ZZ`).join(literal);
    });
    codeHtml.forEach((html, i) => {
        text = text.split(`${codeBase}${i}ZZ`).join(html);
    });
    return text;
}

/**
 * Render chat Markdown to an HTML string safe to assign via `innerHTML`.
 * All input HTML is escaped; only the documented subset (fenced/inline code,
 * h3-h6 headings, bold/italic, hardened links, flat lists, blockquotes,
 * paragraphs/<br>, `<hr>`) becomes markup. Non-string input yields "".
 */
export function renderChatMarkdown(input: unknown): string {
    const normalized = normalizeInput(input);
    if (!normalized.trim()) return "";

    const parsed = parseFencedCodeBlocks(normalized);
    const escaped = escapeHtmlText(parsed.text);

    const parts: string[] = [];
    let paragraphLines: string[] = [];
    let quoteLines: string[] = [];
    let listTag: "ul" | "ol" | null = null;
    let listItems: string[] = [];

    const flushParagraph = (): void => {
        if (paragraphLines.length === 0) return;
        parts.push(`<p>${paragraphLines.map(renderInline).join("<br>")}</p>`);
        paragraphLines = [];
    };
    const flushQuote = (): void => {
        if (quoteLines.length === 0) return;
        parts.push(`<blockquote>${quoteLines.map(renderInline).join("<br>")}</blockquote>`);
        quoteLines = [];
    };
    const flushList = (): void => {
        if (listTag !== null && listItems.length > 0) {
            parts.push(
                `<${listTag}>${listItems.map((item) => `<li>${renderInline(item)}</li>`).join("")}</${listTag}>`
            );
        }
        listTag = null;
        listItems = [];
    };
    const flushAll = (): void => {
        flushParagraph();
        flushQuote();
        flushList();
    };

    for (const line of escaped.split("\n")) {
        const fenceHtml = parsed.htmlByPlaceholder.get(line.trim());
        if (fenceHtml !== undefined) {
            flushAll();
            parts.push(fenceHtml);
            continue;
        }
        if (!line.trim()) {
            flushAll();
            continue;
        }
        const trimmed = line.trim();
        if (/^-{3,}$/.test(trimmed)) {
            flushAll();
            parts.push("<hr>");
            continue;
        }
        const heading = line.match(/^[ \t]{0,3}(#{1,})[ \t]+(.+?)[ \t]*$/);
        if (heading) {
            const content = heading[2].replace(/[ \t]+#+$/, "").trim();
            if (content) {
                flushAll();
                const level = Math.min(heading[1].length + 2, 6);
                parts.push(`<h${level} class="ai-md-h">${renderInline(content)}</h${level}>`);
                continue;
            }
        }
        // The blockquote marker reaches the block parser already escaped.
        const quote = line.match(/^[ \t]{0,3}(?:>|&gt;)[ \t]?(.*)$/);
        if (quote) {
            flushParagraph();
            flushList();
            quoteLines.push(quote[1].trim());
            continue;
        }
        const unordered = line.match(/^[ \t]{0,3}[-*+][ \t]+(.+?)[ \t]*$/);
        if (unordered) {
            flushParagraph();
            flushQuote();
            if (listTag !== "ul") {
                flushList();
                listTag = "ul";
            }
            listItems.push(unordered[1].trim());
            continue;
        }
        const ordered = line.match(/^[ \t]{0,3}\d{1,9}[.)][ \t]+(.+?)[ \t]*$/);
        if (ordered) {
            flushParagraph();
            flushQuote();
            if (listTag !== "ol") {
                flushList();
                listTag = "ol";
            }
            listItems.push(ordered[1].trim());
            continue;
        }
        flushQuote();
        flushList();
        paragraphLines.push(trimmed);
    }
    flushAll();
    return parts.join("\n");
}

/**
 * List the closed fenced code blocks in raw chat Markdown, in order, for a
 * "copy code" affordance. `code` is the raw, unescaped content without the
 * newline before the closing fence; `language` is the sanitized
 * [a-z0-9-]{1,20} token or "" when absent/invalid. Unclosed fences are
 * excluded. Non-string input yields [].
 */
export function extractChatCodeBlocks(input: unknown): ChatCodeBlock[] {
    const normalized = normalizeInput(input);
    if (!normalized) return [];
    return parseFencedCodeBlocks(normalized).blocks.map((block) => ({
        language: block.language,
        code: block.code
    }));
}
