/**
 * Opt-in persistence for the AI chat workspace: when the user ticks
 * "Remember on this device", the API key, connection settings, and
 * chat history are kept in localStorage so a reload restores them.
 * Pure (de)serialization here; the workspace owns the actual storage
 * access and the opt-in flag. With the flag off (the default) nothing
 * is read beyond the one flag probe and nothing is ever written.
 *
 * Decisions:
 * - History persists at most MAX_STORED_MESSAGES (100) entries and
 *   MAX_STORED_HISTORY_BYTES of JSON; oldest entries drop first.
 * - Image parts are kept only when small (<= MAX_STORED_IMAGE_URL_LENGTH
 *   chars per data URL): Lens/tab captures can be megabytes, which
 *   would blow the localStorage quota and evict everything else.
 * - Only user/assistant/tool messages persist; the request-scoped
 *   system prompt is never part of the committed transcript.
 * - Restore is defensive: malformed entries are dropped, never thrown.
 */

export const AI_REMEMBER_STORAGE_KEY = "superfission-ai-remember";
export const AI_KEY_STORAGE_KEY = "superfission-ai-key";
export const AI_SETTINGS_STORAGE_KEY = "superfission-ai-settings";
export const AI_HISTORY_STORAGE_KEY = "superfission-ai-history";

export const MAX_STORED_MESSAGES = 100;
export const MAX_STORED_HISTORY_BYTES = 1_500_000;
export const MAX_STORED_IMAGE_URL_LENGTH = 350_000;
export const MAX_STORED_MESSAGE_LENGTH = 100_000;
export const MAX_STORED_DRAFT_LENGTH = 32_000;
export const MAX_STORED_TOOL_CALLS = 8;

export interface StoredAiSettings {
    baseUrl: string;
    model: string;
    agentMode: boolean;
    draft: string;
}

export type StoredAiContentPart =
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } };

export interface StoredAiToolCall {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
}

export interface StoredAiMessage {
    role: "user" | "assistant" | "tool";
    content: string | StoredAiContentPart[];
    tool_calls?: StoredAiToolCall[];
    tool_call_id?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value: unknown, cap: number): string {
    return typeof value === "string" ? value.slice(0, cap) : "";
}

function parseJson(raw: unknown): unknown {
    if (typeof raw !== "string" || !raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

/** Sanitize untrusted settings data; null when not a settings record. */
export function parseStoredAiSettings(raw: unknown): StoredAiSettings | null {
    const record = isRecord(raw) ? raw : isRecord(parseJson(raw)) ? (parseJson(raw) as Record<string, unknown>) : null;
    if (!record) return null;
    return {
        baseUrl: cleanString(record.baseUrl, 4096),
        model: cleanString(record.model, 256),
        agentMode: record.agentMode === true,
        draft: cleanString(record.draft, MAX_STORED_DRAFT_LENGTH),
    };
}

export function serializeStoredAiSettings(settings: unknown): string {
    const clean = parseStoredAiSettings(settings) ?? { baseUrl: "", model: "", agentMode: false, draft: "" };
    return JSON.stringify(clean);
}

function sanitizeContentParts(value: unknown): StoredAiContentPart[] | null {
    if (!Array.isArray(value)) return null;
    const parts: StoredAiContentPart[] = [];
    for (const part of value) {
        if (!isRecord(part)) continue;
        if (part.type === "text" && typeof part.text === "string" && part.text) {
            parts.push({ type: "text", text: part.text.slice(0, MAX_STORED_MESSAGE_LENGTH) });
        } else if (
            part.type === "image_url" &&
            isRecord(part.image_url) &&
            typeof part.image_url.url === "string" &&
            part.image_url.url.startsWith("data:image/") &&
            part.image_url.url.length <= MAX_STORED_IMAGE_URL_LENGTH
        ) {
            parts.push({ type: "image_url", image_url: { url: part.image_url.url } });
        }
    }
    return parts.length > 0 ? parts : null;
}

function sanitizeToolCalls(value: unknown): StoredAiToolCall[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const calls: StoredAiToolCall[] = [];
    for (const call of value) {
        if (calls.length >= MAX_STORED_TOOL_CALLS) break;
        if (!isRecord(call) || !isRecord(call.function)) continue;
        const id = cleanString(call.id, 256);
        const name = cleanString(call.function.name, 256);
        if (!id || !name) continue;
        calls.push({
            id,
            type: "function",
            function: { name, arguments: cleanString(call.function.arguments, 20_000) },
        });
    }
    return calls.length > 0 ? calls : undefined;
}

/**
 * Sanitize a transcript for storage/restore: user/assistant/tool
 * roles only, content capped, oversized images dropped, at most the
 * last MAX_STORED_MESSAGES entries. Entries with no usable content
 * and no tool calls are skipped.
 */
export function sanitizeStoredAiHistory(messages: unknown): StoredAiMessage[] {
    if (!Array.isArray(messages)) return [];
    const clean: StoredAiMessage[] = [];
    for (const entry of messages) {
        if (!isRecord(entry)) continue;
        const role = entry.role;
        if (role !== "user" && role !== "assistant" && role !== "tool") continue;
        let content: StoredAiMessage["content"] | null = null;
        if (typeof entry.content === "string") {
            content = entry.content.slice(0, MAX_STORED_MESSAGE_LENGTH);
        } else {
            content = sanitizeContentParts(entry.content);
        }
        const toolCalls = sanitizeToolCalls(entry.tool_calls);
        if ((content === null || content === "") && !toolCalls) continue;
        const message: StoredAiMessage = { role, content: content ?? "" };
        if (toolCalls) message.tool_calls = toolCalls;
        if (role === "tool") {
            const toolCallId = cleanString(entry.tool_call_id, 256);
            if (toolCallId) message.tool_call_id = toolCallId;
        }
        clean.push(message);
    }
    return clean.slice(-MAX_STORED_MESSAGES);
}

/**
 * Serialize a transcript to storage JSON, dropping the oldest
 * entries until the payload fits MAX_STORED_HISTORY_BYTES.
 */
export function serializeStoredAiHistory(messages: unknown): string {
    let clean = sanitizeStoredAiHistory(messages);
    let json = JSON.stringify(clean);
    while (clean.length > 0 && json.length > MAX_STORED_HISTORY_BYTES) {
        clean = clean.slice(1);
        json = JSON.stringify(clean);
    }
    return json;
}

/** Parse stored history JSON back into a sanitized transcript. */
export function parseStoredAiHistory(raw: unknown): StoredAiMessage[] {
    return sanitizeStoredAiHistory(parseJson(raw));
}
