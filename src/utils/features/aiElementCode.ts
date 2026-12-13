/**
 * AI element-code generation helpers for the DevTools Elements pane:
 * builds the chat messages that ask an OpenAI-compatible model
 * (crax-gpt by default, see aiPartner/aiChat) for CSS, HTML, or
 * JavaScript targeting the currently selected page element, and
 * extracts the code back out of the model's reply. Pure and
 * deterministic: no DOM, storage, network, or imports. The network
 * call itself lives in the workspace via the aiChat client.
 *
 * Decisions where the shape left room:
 * - The model is instructed to reply with exactly one fenced code
 *   block. `extractGeneratedCode` takes the first fence (any language
 *   tag); with no fence it returns the trimmed reply (capped), so
 *   models that ignore the instruction still produce usable code.
 * - Element context is aggressively capped (outerHTML 4000 chars,
 *   attribute count/values, text 300 chars) so a huge page subtree
 *   can never blow the request budget; truncation is silent because
 *   the markup is a hint for the model, not a faithful copy.
 * - Script/style *contents* inside the captured outerHTML are kept
 *   (the model may need them for context) but the whole context is
 *   sent only to the user-configured endpoint with their own key.
 */

export const MAX_GENERATED_CODE_LENGTH = 20_000;
export const MAX_CONTEXT_HTML_LENGTH = 4_000;
export const MAX_CONTEXT_TEXT_LENGTH = 300;
export const MAX_CONTEXT_ATTRIBUTES = 24;
export const MAX_CONTEXT_ATTRIBUTE_VALUE_LENGTH = 200;
export const MAX_PROMPT_LENGTH = 1_000;

export type ElementCodeKind = "css" | "html" | "javascript";

export const ELEMENT_CODE_KINDS: readonly ElementCodeKind[] = ["css", "html", "javascript"];

export interface ElementCodeContext {
    tagName: string;
    id: string;
    className: string;
    attributes: Record<string, string>;
    outerHTML: string;
    text: string;
    url: string;
}

export interface ElementCodeMessage {
    role: "system" | "user";
    content: string;
}

export interface ExtractedGeneratedCode {
    code: string;
    language: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function cleanSingleLine(value: unknown, cap: number): string {
    if (typeof value !== "string") return "";
    return value
        .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, cap)
        .trimEnd();
}

function cleanMultiline(value: unknown, cap: number): string {
    if (typeof value !== "string") return "";
    return value
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ")
        .replace(/\r\n?/g, "\n")
        .slice(0, cap);
}

export function sanitizeElementCodeKind(value: unknown): ElementCodeKind {
    if (value === "css" || value === "html" || value === "javascript") return value;
    return "css";
}

export function sanitizeElementCodePrompt(value: unknown): string {
    return cleanSingleLine(value, MAX_PROMPT_LENGTH);
}

/**
 * Sanitize untrusted element data into a capped generation context.
 * Attribute names/values are single-lined and capped; at most
 * MAX_CONTEXT_ATTRIBUTES entries survive (insertion order); the URL
 * is kept single-line (callers pass the already-decoded page URL).
 */
export function sanitizeElementCodeContext(raw: unknown): ElementCodeContext {
    const record: Record<string, unknown> = isRecord(raw) ? raw : {};
    const attributes: Record<string, string> = {};
    if (isRecord(record.attributes)) {
        for (const [name, value] of Object.entries(record.attributes)) {
            if (Object.keys(attributes).length >= MAX_CONTEXT_ATTRIBUTES) break;
            const cleanName = cleanSingleLine(name, 64);
            if (!cleanName) continue;
            attributes[cleanName] = cleanSingleLine(value, MAX_CONTEXT_ATTRIBUTE_VALUE_LENGTH);
        }
    }
    return {
        tagName: cleanSingleLine(record.tagName, 64).toLowerCase() || "element",
        id: cleanSingleLine(record.id, 200),
        className: cleanSingleLine(record.className, 400),
        attributes,
        outerHTML: cleanMultiline(record.outerHTML, MAX_CONTEXT_HTML_LENGTH),
        text: cleanSingleLine(record.text, MAX_CONTEXT_TEXT_LENGTH),
        url: cleanSingleLine(record.url, 2048),
    };
}

const KIND_INSTRUCTIONS: Record<ElementCodeKind, string> = {
    css: "Generate CSS only (no selectors wrapper, no HTML). Target the selected element with selectors that will match it in the page (prefer its id/classes), and include any needed descendant or pseudo-element rules in the same stylesheet text.",
    html: "Generate a complete replacement HTML fragment for the selected element (same root tag unless the request says otherwise). It must be valid to assign as the element's outerHTML.",
    javascript: "Generate JavaScript only. It runs in the page with the selected element available as the variable $0. Use self-contained code (wrap in an IIFE if needed) and do not redeclare $0.",
};

/**
 * Build the system+user messages for one generation request. The
 * system message pins the reply shape (single fenced block, no
 * prose) because `extractGeneratedCode` relies on it.
 */
export function buildElementCodeMessages(input: {
    prompt?: unknown;
    kind?: unknown;
    context?: unknown;
}): ElementCodeMessage[] {
    const kind = sanitizeElementCodeKind(input?.kind);
    const prompt = sanitizeElementCodePrompt(input?.prompt);
    const ctx = sanitizeElementCodeContext(input?.context);
    const system = [
        `You are a precise front-end code generator inside a browser DevTools panel.`,
        KIND_INSTRUCTIONS[kind],
        `Reply with ONLY a single fenced code block tagged ${kind} containing the complete code. No explanation, no markdown outside the fence.`,
    ].join(" ");
    const attrLines = Object.entries(ctx.attributes)
        .map(([name, value]) => `  ${name}="${value}"`)
        .join("\n");
    const user = [
        `Request: ${prompt || "(no specific request — produce a tasteful improvement for this element)"}`,
        ``,
        `Selected element:`,
        `- tag: <${ctx.tagName}>${ctx.id ? ` id="${ctx.id}"` : ""}${ctx.className ? ` class="${ctx.className}"` : ""}`,
        attrLines ? `- attributes:\n${attrLines}` : `- attributes: (none)`,
        ctx.text ? `- text: ${ctx.text}` : null,
        ctx.url ? `- page URL: ${ctx.url}` : null,
        ``,
        `Current outerHTML (may be truncated):`,
        ctx.outerHTML || "(unavailable)",
    ]
        .filter((line): line is string => line !== null)
        .join("\n");
    return [
        { role: "system", content: system },
        { role: "user", content: user },
    ];
}

/**
 * Extract generated code from a model reply: the first fenced block
 * wins (language tag lowercased, defaulting to the requested kind);
 * fence-less replies return the trimmed text. Empty replies yield
 * an empty code string. Output is capped at
 * MAX_GENERATED_CODE_LENGTH.
 */
export function extractGeneratedCode(response: unknown, kind?: unknown): ExtractedGeneratedCode {
    const wanted = sanitizeElementCodeKind(kind);
    const text = typeof response === "string" ? response : "";
    const fence = /```([A-Za-z0-9_-]*)\s*\n([\s\S]*?)```/.exec(text);
    if (fence) {
        const language = (fence[1] ?? "").toLowerCase() || wanted;
        return { code: fence[2].trim().slice(0, MAX_GENERATED_CODE_LENGTH), language };
    }
    return { code: text.trim().slice(0, MAX_GENERATED_CODE_LENGTH), language: wanted };
}
