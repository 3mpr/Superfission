/**
 * OpenCode-like agent transcript / step model for the chat UI: a live
 * step list while an agent run is in flight, plus a structured view of a
 * committed transcript. Pure and deterministic: no DOM, storage, or
 * imports. Clock and id sources are injectable (`now` / `id` / `counter`
 * parameters); nothing here calls Date.now() or Math.random() — a
 * missing or invalid `now` repairs to 0, and generated ids derive from
 * the injected `now`/`counter`, the step kind/call, and the input
 * length, uniquified against ids already present. The AIMessage shapes
 * (aiChat.ts) and the tool-call summary format (summarizeToolCall in
 * agentTools.ts) are mirrored locally instead of imported, keeping this
 * module standalone like notes.ts.
 *
 * Decisions where the shape left room:
 * - A live tool call is one step (`kind: "tool-call"`, status "running"
 *   at start). Completing, failing, or denying it rewrites that same
 *   step's status/result on a copy — the kind is preserved, so a run
 *   never shows a call and a separate result step for one call.
 * - Reducers match by `toolCallId` first, then by step `id` (fallback),
 *   first match wins. An unknown or empty id is a no-op that returns
 *   the exact input array reference (documented, so callers can use
 *   reference equality to skip renders); a recognized transition
 *   returns a new array with a new object for the changed step and the
 *   untouched step references reused. Inputs are never mutated.
 * - Optional step fields are omitted entirely when absent (never set
 *   to `undefined`), including `round: 0` when round 0 is supplied.
 * - `appendTextStep` defaults depend on kind: text/tool-result steps
 *   are "done", approval steps "pending", error steps "error". Its
 *   title is an explicit title or the first non-empty text line; the
 *   full text is kept in `detail` only when it differs from the title.
 * - `timelineItemsFromMessages` pairs tool results to calls
 *   sequentially by `tool_call_id` (the order the agent loop commits:
 *   assistant tool_calls, then their tool results). A paired call gets
 *   `status: "done"` and the raw result string as `resultText` (result
 *   JSON is never parsed); an unpaired call stays "pending" with no
 *   `resultText`. A result with no unpaired call waiting — an orphan,
 *   a duplicate result for an already-paired call, or a missing id —
 *   becomes its own "tool-result" item at its transcript position.
 *   The first result wins per call. An assistant message carrying both
 *   text and tool_calls becomes one "tool-call-group" item holding
 *   both (text "", no synthesized "Called X" label). System messages
 *   are skipped (the request-scoped system prompt is not part of the
 *   committed transcript), as are entries with no usable text, images,
 *   or tool calls.
 * - Timeline `argsText` is `formatToolArgs(...)` output: a single-line
 *   `key=value` summary for JSON-object arguments, otherwise the raw
 *   text collapsed to one line, capped at MAX_TOOL_ARGS_LENGTH.
 * - `summarizeAgentRun` counts distinct valid `round` values present
 *   as `rounds` (0-based loop rounds 0 and 1 therefore report 2).
 */

export type AgentStepKind = "text" | "tool-call" | "tool-result" | "approval" | "error";

export type AgentStepStatus = "running" | "done" | "error" | "denied" | "pending";

/** One live step in an agent run; optional fields are omitted when absent. */
export interface AgentStep {
    id: string;
    kind: AgentStepKind;
    status: AgentStepStatus;
    title: string;
    detail?: string;
    toolName?: string;
    toolCallId?: string;
    argsText?: string;
    resultText?: string;
    round?: number;
    createdAt: number;
}

/** Options for startToolStep; aliases mirror the workspace call shapes. */
export interface StartToolStepInput {
    toolName?: string;
    /** Alias for toolName (the renderMessages fallback shape). */
    name?: string;
    /** Human-readable call summary, e.g. summarizeToolCall output. */
    summary?: string;
    title?: string;
    detail?: string;
    /** Raw arguments (JSON string or object); formatted into argsText. */
    argsText?: unknown;
    args?: unknown;
    callId?: string;
    toolCallId?: string;
    round?: number;
    now?: number;
    createdAt?: number;
    id?: string;
    /** Injected counter/sequence used in a generated id. */
    counter?: number;
    status?: AgentStepStatus;
}

/** Options for appendTextStep (object form). */
export interface AppendTextStepInput {
    text?: unknown;
    content?: unknown;
    title?: string;
    detail?: string;
    kind?: AgentStepKind;
    status?: AgentStepStatus;
    resultText?: string;
    toolName?: string;
    name?: string;
    callId?: string;
    toolCallId?: string;
    argsText?: unknown;
    args?: unknown;
    round?: number;
    now?: number;
    createdAt?: number;
    id?: string;
    counter?: number;
}

/** Options form accepted anywhere a call id is expected. */
export interface ToolStepRefInput {
    callId?: string;
    toolCallId?: string;
    tool_call_id?: string;
    id?: string;
    resultText?: unknown;
    text?: unknown;
    result?: unknown;
    message?: unknown;
    error?: unknown;
    now?: number;
}

export interface TimelineToolCall {
    id: string;
    name: string;
    argsText: string;
    resultText?: string;
    status: AgentStepStatus;
}

export interface TimelineItem {
    kind: "user" | "assistant" | "tool-result" | "tool-call-group";
    text: string;
    images?: string[];
    toolCalls?: TimelineToolCall[];
}

export interface AgentRunSummary {
    toolCount: number;
    errorCount: number;
    deniedCount: number;
    rounds: number;
}

export const MAX_TOOL_ARGS_LENGTH = 200;
export const MAX_STEP_TITLE_LENGTH = 120;
export const MAX_STEP_DETAIL_LENGTH = 1000;
export const MAX_ID_LENGTH = 128;

const ELLIPSIS = "…";
const REDACTED = "•••";
const DENIED_MESSAGE = "User denied this action";
const KEY_ORDER = ["ref", "url", "amount", "value", "text"];
// Mirror of the sensitive-key redaction in agentTools.summarizeToolCall.
const SENSITIVE_KEY = /pass|secret|token|api[-_]?key|otp|pin|cvv|cvc|ssn|card|code/i;
const STEP_KINDS: AgentStepKind[] = ["text", "tool-call", "tool-result", "approval", "error"];
const STEP_STATUSES: AgentStepStatus[] = ["running", "done", "error", "denied", "pending"];

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

// Injected clock only: a missing/invalid `now` repairs to 0. This module
// never reads the wall clock, so pure transforms stay deterministic.
function resolveNow(now?: unknown): number {
    return typeof now === "number" && Number.isFinite(now) && now >= 0 ? now : 0;
}

function pickTimestamp(record: Record<string, unknown>): number {
    if (record.now !== undefined) return resolveNow(record.now);
    return resolveNow(record.createdAt);
}

function isAgentStepKind(value: unknown): value is AgentStepKind {
    return typeof value === "string" && (STEP_KINDS as string[]).includes(value);
}

function isAgentStepStatus(value: unknown): value is AgentStepStatus {
    return typeof value === "string" && (STEP_STATUSES as string[]).includes(value);
}

function sanitizeRound(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) && value >= 0
        ? Math.floor(value)
        : undefined;
}

function cleanSingleLine(value: string): string {
    return value
        .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_STEP_TITLE_LENGTH)
        .trimEnd();
}

function collapseInline(value: string): string {
    return value.replace(/\s+/g, " ").trim();
}

function truncateWithEllipsis(value: string, max: number): string {
    if (value.length <= max) return value;
    if (max <= 0) return "";
    if (max === 1) return ELLIPSIS;
    return value.slice(0, max - ELLIPSIS.length) + ELLIPSIS;
}

function safeString(value: unknown): string {
    try {
        return String(value);
    } catch {
        try {
            return Object.prototype.toString.call(value);
        } catch {
            return "";
        }
    }
}

// Coerce a scalar to text; objects/arrays become compact JSON (result
// strings therefore stay exactly as supplied, JSON included).
function coerceText(value: unknown): string {
    if (typeof value === "string") return value;
    if (value === null || value === undefined) return "";
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
        return String(value);
    }
    if (typeof value === "object") {
        try {
            const json = JSON.stringify(value);
            return typeof json === "string" ? json : safeString(value);
        } catch {
            return safeString(value);
        }
    }
    return safeString(value);
}

function scalarText(value: unknown): string {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
        return String(value);
    }
    return "";
}

function sanitizeDetail(value: unknown): string {
    const text = coerceText(value).trim();
    return text.length > MAX_STEP_DETAIL_LENGTH
        ? text.slice(0, MAX_STEP_DETAIL_LENGTH).trimEnd()
        : text;
}

function sanitizeId(value: unknown): string | null {
    const text = scalarText(value).trim();
    if (!text || text.length > MAX_ID_LENGTH) return null;
    if (/[\s\u0000-\u001f\u007f-\u009f]/.test(text)) return null;
    return text;
}

function sanitizeCallId(value: unknown): string | undefined {
    const text = scalarText(value).trim();
    return text ? text.slice(0, MAX_ID_LENGTH) : undefined;
}

function existingIds(steps: readonly AgentStep[]): Set<string> {
    const ids = new Set<string>();
    for (const step of steps) {
        if (isRecord(step) && typeof step.id === "string") ids.add(step.id);
    }
    return ids;
}

function uniquifyId(steps: readonly AgentStep[], candidate: string): string {
    const taken = existingIds(steps);
    if (!taken.has(candidate)) return candidate;
    let suffix = 2;
    while (taken.has(`${candidate}_${suffix}`)) suffix += 1;
    return `${candidate}_${suffix}`;
}

function idSegment(seed: string | undefined): string {
    if (!seed) return "";
    const cleaned = seed
        .trim()
        .replace(/[^\p{L}\p{N}_-]+/gu, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 48)
        .replace(/_+$/g, "");
    return cleaned ? `_${cleaned}` : "";
}

// Deterministic generated ids: derived from the injected counter when
// one is supplied, else from the injected `now` plus the input length,
// plus an optional readable seed (call id / tool name). No randomness.
function generateStepId(
    steps: readonly AgentStep[],
    prefix: string,
    now: number,
    seed: string | undefined,
    counter: unknown
): string {
    const segment = idSegment(seed);
    const stem =
        typeof counter === "number" && Number.isFinite(counter) && counter >= 0
            ? `${prefix}_${Math.floor(counter)}${segment}`
            : `${prefix}${segment}_${now.toString(36)}_${steps.length.toString(36)}`;
    return uniquifyId(steps, stem);
}

function resolveStepId(
    steps: readonly AgentStep[],
    prefix: string,
    now: number,
    seed: string | undefined,
    record: Record<string, unknown>
): string {
    const supplied = sanitizeId(record.id ?? record.stepId);
    if (supplied) return uniquifyId(steps, supplied);
    return generateStepId(steps, prefix, now, seed, record.counter ?? record.seq);
}

// Mirror of agentTools.formatArgValue: sensitive keys redacted, string
// and nested values previewed on one line (60 chars + ellipsis).
function previewArgText(text: string): string {
    const collapsed = collapseInline(text);
    return collapsed.length <= 60 ? collapsed : collapsed.slice(0, 60) + ELLIPSIS;
}

function formatArgValue(key: string, value: unknown): string {
    if (SENSITIVE_KEY.test(key)) return REDACTED;
    if (typeof value === "string") return previewArgText(value);
    if (
        typeof value === "number" ||
        typeof value === "boolean" ||
        typeof value === "bigint" ||
        value === null
    ) {
        return String(value);
    }
    if (value === undefined) return "undefined";
    if (Array.isArray(value) || isRecord(value)) {
        try {
            const json = JSON.stringify(value);
            return previewArgText(typeof json === "string" ? json : safeString(value));
        } catch {
            return "[Circular]";
        }
    }
    return previewArgText(safeString(value));
}

function formatObjectArgs(record: Record<string, unknown>): string {
    let entries: [string, unknown][] = [];
    try {
        entries = Object.entries(record);
    } catch {
        return "";
    }
    if (entries.length === 0) return "";
    // Mirror summarizeToolCall ordering: ref/url/amount/value/text first.
    const present = new Map(entries);
    const ordered: [string, unknown][] = [];
    for (const key of KEY_ORDER) {
        if (present.has(key)) ordered.push([key, present.get(key)]);
    }
    for (const entry of entries) {
        if (!KEY_ORDER.includes(entry[0])) ordered.push(entry);
    }
    const parts: string[] = [];
    for (const [key, value] of ordered) {
        const cleanKey = collapseInline(key);
        if (!cleanKey) continue;
        parts.push(`${cleanKey}=${formatArgValue(key, value)}`);
    }
    return parts.join(", ");
}

/**
 * Format tool-call arguments as a single-line summary. A JSON object
 * (string or already-parsed) becomes `key=value` pairs in
 * summarizeToolCall order, with sensitive keys redacted and long values
 * previewed; anything else (JSON array/scalar, bad JSON, plain text)
 * is returned as raw text collapsed to one line. The result is capped
 * at MAX_TOOL_ARGS_LENGTH chars (ellipsis-terminated). Empty, null, or
 * undefined input yields "".
 */
export function formatToolArgs(argsText: unknown): string {
    let formatted = "";
    try {
        if (argsText === null || argsText === undefined) {
            formatted = "";
        } else if (typeof argsText === "string") {
            const trimmed = argsText.trim();
            if (trimmed) {
                try {
                    const parsed: unknown = JSON.parse(trimmed);
                    formatted = isRecord(parsed)
                        ? formatObjectArgs(parsed)
                        : collapseInline(trimmed);
                } catch {
                    formatted = collapseInline(trimmed);
                }
            }
        } else if (isRecord(argsText)) {
            formatted = formatObjectArgs(argsText);
        } else if (Array.isArray(argsText)) {
            formatted = collapseInline(coerceText(argsText));
        } else if (
            typeof argsText === "number" ||
            typeof argsText === "boolean" ||
            typeof argsText === "bigint"
        ) {
            formatted = String(argsText);
        } else {
            formatted = collapseInline(safeString(argsText));
        }
    } catch {
        formatted = collapseInline(safeString(argsText));
    }
    return truncateWithEllipsis(formatted, MAX_TOOL_ARGS_LENGTH);
}

function baseSteps(steps: readonly AgentStep[]): AgentStep[] {
    return Array.isArray(steps) ? [...steps] : [];
}

// Match by toolCallId first, then by step id; first match wins.
function findStepIndex(steps: readonly AgentStep[], key: string): number {
    if (!key) return -1;
    for (let index = 0; index < steps.length; index += 1) {
        const step = steps[index] as unknown;
        if (isRecord(step) && scalarText(step.toolCallId).trim() === key) return index;
    }
    for (let index = 0; index < steps.length; index += 1) {
        const step = steps[index] as unknown;
        if (isRecord(step) && scalarText(step.id).trim() === key) return index;
    }
    return -1;
}

// Unknown id: return the input array itself (same reference, unchanged).
// Known id: new array, new object for the changed step, other step
// references reused; the input array and steps are never mutated.
function replaceStep(
    steps: readonly AgentStep[],
    index: number,
    patch: Partial<AgentStep>
): AgentStep[] {
    if (index < 0) return steps as AgentStep[];
    return steps.map((step, position) =>
        position === index ? { ...step, ...patch } : step
    );
}

function keyFromRef(value: unknown): string {
    if (isRecord(value)) {
        return (
            sanitizeCallId(value.callId) ??
            sanitizeCallId(value.toolCallId) ??
            sanitizeCallId(value.tool_call_id) ??
            sanitizeCallId(value.id) ??
            ""
        );
    }
    return sanitizeCallId(value) ?? "";
}

function firstPresent(record: Record<string, unknown>, fields: string[]): unknown {
    for (const field of fields) {
        if (record[field] !== undefined) return record[field];
    }
    return undefined;
}

function hasField(record: Record<string, unknown>, fields: string[]): boolean {
    return fields.some((field) => Object.prototype.hasOwnProperty.call(record, field));
}

/**
 * Append a running tool-call step. The title is `summary` when given
 * (e.g. summarizeToolCall output), else `title`, else the tool name,
 * else "Tool call". `argsText`/`args` are formatted via formatToolArgs.
 * Returns a new array; the input is not mutated. Non-array input is
 * treated as an empty step list.
 */
export function startToolStep(
    steps: readonly AgentStep[],
    input: StartToolStepInput = {}
): AgentStep[] {
    const base = baseSteps(steps);
    const record: Record<string, unknown> = isRecord(input) ? input : {};
    const now = pickTimestamp(record);
    const toolName =
        cleanSingleLine(scalarText(firstPresent(record, ["toolName", "name"]))) || undefined;
    const summary = cleanSingleLine(
        scalarText(firstPresent(record, ["summary", "title"]))
    );
    const detail = sanitizeDetail(record.detail);
    const callId = sanitizeCallId(
        firstPresent(record, ["callId", "toolCallId", "tool_call_id"])
    );
    const argsField = hasField(record, ["argsText", "args", "arguments"])
        ? firstPresent(record, ["argsText", "args", "arguments"])
        : undefined;
    const formattedArgs = argsField !== undefined ? formatToolArgs(argsField) : "";
    const round = sanitizeRound(record.round);
    const step: AgentStep = {
        id: resolveStepId(base, "tool", now, callId ?? toolName, record),
        kind: "tool-call",
        status: isAgentStepStatus(record.status) ? record.status : "running",
        title: summary || toolName || "Tool call",
        createdAt: now,
    };
    if (detail) step.detail = detail;
    if (toolName) step.toolName = toolName;
    if (callId) step.toolCallId = callId;
    if (formattedArgs) step.argsText = formattedArgs;
    if (round !== undefined) step.round = round;
    return [...base, step];
}

/**
 * Mark the step matching `callId` done and store `resultText` verbatim
 * (non-string results are coerced: objects/arrays become compact JSON).
 * `now` is accepted for symmetry with the live loop but not stored —
 * AgentStep carries only `createdAt`. Unknown id: returns the input
 * array reference unchanged.
 */
export function completeToolStep(
    steps: readonly AgentStep[],
    callId: string | ToolStepRefInput,
    resultText?: unknown,
    now?: number | { now?: unknown; createdAt?: unknown }
): AgentStep[] {
    if (!Array.isArray(steps)) return [];
    const key = keyFromRef(callId);
    let result: unknown = resultText;
    if (isRecord(callId) && result === undefined) {
        result = firstPresent(callId, ["resultText", "text", "result", "message"]);
    }
    if (isRecord(resultText)) {
        const nested = firstPresent(resultText, ["resultText", "text", "result", "message"]);
        if (nested !== undefined) result = nested;
    }
    void now;
    const index = findStepIndex(steps, key);
    if (index < 0) return steps as AgentStep[];
    return replaceStep(steps, index, {
        status: "done",
        resultText: coerceText(result),
    });
}

/**
 * Mark the step matching `callId` as errored, storing `message` as both
 * `resultText` and `detail`. Unknown id: returns the input array
 * reference unchanged.
 */
export function failToolStep(
    steps: readonly AgentStep[],
    callId: string | ToolStepRefInput,
    message?: unknown
): AgentStep[] {
    if (!Array.isArray(steps)) return [];
    const key = keyFromRef(callId);
    let text: unknown = message;
    if (isRecord(callId) && text === undefined) {
        text = firstPresent(callId, ["message", "error", "detail", "resultText", "text"]);
    }
    if (isRecord(message)) {
        const nested = firstPresent(message, ["message", "error", "detail", "resultText", "text"]);
        if (nested !== undefined) text = nested;
    }
    const index = findStepIndex(steps, key);
    if (index < 0) return steps as AgentStep[];
    const coerced = coerceText(text);
    const patch: Partial<AgentStep> = { status: "error", resultText: coerced };
    if (coerced) patch.detail = coerced;
    return replaceStep(steps, index, patch);
}

/**
 * Mark the step matching `callId` denied (the user refused approval).
 * The stored message defaults to "User denied this action", mirroring
 * the agent loop's denial tool result. Unknown id: returns the input
 * array reference unchanged.
 */
export function denyToolStep(
    steps: readonly AgentStep[],
    callId: string | ToolStepRefInput,
    message?: unknown
): AgentStep[] {
    if (!Array.isArray(steps)) return [];
    const key = keyFromRef(callId);
    let text: unknown = message;
    if (isRecord(callId) && text === undefined) {
        text = firstPresent(callId, ["message", "error", "detail", "resultText", "text"]);
    }
    if (isRecord(message)) {
        const nested = firstPresent(message, ["message", "error", "detail", "resultText", "text"]);
        if (nested !== undefined) text = nested;
    }
    const coerced = coerceText(text).trim() ? coerceText(text) : DENIED_MESSAGE;
    const index = findStepIndex(steps, key);
    if (index < 0) return steps as AgentStep[];
    return replaceStep(steps, index, {
        status: "denied",
        resultText: coerced,
        detail: coerced,
    });
}

const KIND_LABELS: Record<AgentStepKind, string> = {
    text: "Text",
    "tool-call": "Tool call",
    "tool-result": "Tool result",
    approval: "Approval",
    error: "Error",
};

const KIND_PREFIXES: Record<AgentStepKind, string> = {
    text: "text",
    "tool-call": "tool",
    "tool-result": "tool-result",
    approval: "approval",
    error: "error",
};

function deriveTitleFromText(text: string): string {
    for (const line of text.split("\n")) {
        const cleaned = cleanSingleLine(line);
        if (cleaned) return cleaned;
    }
    return "";
}

/**
 * Append a non-tool (or generic) step. Accepts either
 * `appendTextStep(steps, text, now?, id?)`,
 * `appendTextStep(steps, { text, now, id, ... })`, or a trailing
 * options object. Defaults: kind "text", status "done" (approval ->
 * "pending", error -> "error"); title derives from the first non-empty
 * text line. Returns a new array; the input is not mutated.
 */
export function appendTextStep(
    steps: readonly AgentStep[],
    inputOrText?: string | AppendTextStepInput,
    nowOrOptions?: number | AppendTextStepInput | string,
    id?: string
): AgentStep[] {
    const base = baseSteps(steps);
    const record: Record<string, unknown> = {};
    if (isRecord(inputOrText)) {
        Object.assign(record, inputOrText);
    } else if (inputOrText !== undefined) {
        record.text = inputOrText;
    }
    if (typeof nowOrOptions === "number") {
        record.now = nowOrOptions;
    } else if (typeof nowOrOptions === "string") {
        if (record.id === undefined) record.id = nowOrOptions;
    } else if (isRecord(nowOrOptions)) {
        Object.assign(record, nowOrOptions);
    }
    if (id !== undefined) record.id = id;

    const now = pickTimestamp(record);
    const kind: AgentStepKind = isAgentStepKind(record.kind) ? record.kind : "text";
    const status: AgentStepStatus = isAgentStepStatus(record.status)
        ? record.status
        : kind === "error"
          ? "error"
          : kind === "approval"
            ? "pending"
            : "done";
    const primaryText = coerceText(firstPresent(record, ["text", "content", "body"]));
    const explicitTitle = cleanSingleLine(scalarText(record.title));
    const title =
        explicitTitle || deriveTitleFromText(primaryText) || KIND_LABELS[kind];
    const toolName =
        cleanSingleLine(scalarText(firstPresent(record, ["toolName", "name"]))) || undefined;
    const callId = sanitizeCallId(
        firstPresent(record, ["callId", "toolCallId", "tool_call_id"])
    );
    const argsField = hasField(record, ["argsText", "args", "arguments"])
        ? firstPresent(record, ["argsText", "args", "arguments"])
        : undefined;
    const formattedArgs = argsField !== undefined ? formatToolArgs(argsField) : "";
    const round = sanitizeRound(record.round);

    let detail = sanitizeDetail(record.detail);
    if (!detail && kind !== "tool-result") {
        const candidate = primaryText.trim();
        if (candidate && candidate !== title) detail = sanitizeDetail(candidate);
    }

    const step: AgentStep = {
        id: resolveStepId(base, KIND_PREFIXES[kind], now, callId ?? toolName, record),
        kind,
        status,
        title,
        createdAt: now,
    };
    if (detail) step.detail = detail;
    if (toolName) step.toolName = toolName;
    if (callId) step.toolCallId = callId;
    if (formattedArgs) step.argsText = formattedArgs;
    if (Object.prototype.hasOwnProperty.call(record, "resultText")) {
        step.resultText = coerceText(record.resultText);
    } else if (kind === "tool-result" && primaryText) {
        step.resultText = primaryText;
    }
    if (round !== undefined) step.round = round;
    return [...base, step];
}

/**
 * Set the matching step (by toolCallId, then id) back to "running".
 * Unknown id, or a step already running, returns the input array
 * reference unchanged; otherwise a new array is returned with only
 * the matched step copied.
 */
export function setStepRunning(
    steps: readonly AgentStep[],
    callIdOrId: string | ToolStepRefInput,
    now?: unknown
): AgentStep[] {
    void now;
    if (!Array.isArray(steps)) return [];
    const key = keyFromRef(callIdOrId);
    const index = findStepIndex(steps, key);
    if (index < 0) return steps as AgentStep[];
    const current = steps[index] as unknown;
    if (isRecord(current) && current.status === "running") return steps as AgentStep[];
    return replaceStep(steps, index, { status: "running" });
}

interface ParsedContent {
    text: string;
    images: string[];
}

function imageUrlFromPart(part: Record<string, unknown>): string | null {
    const nested = part.image_url;
    const candidates: unknown[] = [
        isRecord(nested) ? nested.url : undefined,
        part.imageUrl,
        part.url,
        part.dataUrl,
    ];
    for (const candidate of candidates) {
        if (typeof candidate === "string" && candidate.trim()) return candidate;
    }
    return null;
}

function parseContentParts(content: unknown): ParsedContent {
    if (typeof content === "string") return { text: content, images: [] };
    if (!Array.isArray(content)) return { text: "", images: [] };
    let text = "";
    const images: string[] = [];
    for (const part of content) {
        if (!isRecord(part)) continue;
        const type = typeof part.type === "string" ? part.type : "";
        if (type === "text" || type === "output_text") {
            if (typeof part.text === "string") text += part.text;
            else if (typeof part.content === "string") text += part.content;
        } else if (type === "image_url" || type === "image") {
            const url = imageUrlFromPart(part);
            if (url) images.push(url);
        } else if (!type) {
            // Repair typeless parts that still carry usable fields.
            if (typeof part.text === "string") {
                text += part.text;
            } else {
                const url = imageUrlFromPart(part);
                if (url) images.push(url);
            }
        }
    }
    return { text, images };
}

// Tool results are strings in a valid transcript (JSON stays text); an
// object/array/number result is repaired to its text/JSON form instead
// of dropping the entry, and a missing result becomes "".
function parseToolResultContent(content: unknown): ParsedContent {
    if (typeof content === "string") return { text: content, images: [] };
    if (Array.isArray(content)) return parseContentParts(content);
    if (isRecord(content) || typeof content === "number" || typeof content === "boolean") {
        return { text: coerceText(content), images: [] };
    }
    return { text: "", images: [] };
}

function parseTimelineToolCalls(raw: unknown): TimelineToolCall[] {
    if (!Array.isArray(raw)) return [];
    const calls: TimelineToolCall[] = [];
    raw.forEach((entry, index) => {
        if (!isRecord(entry)) return;
        const fn = isRecord(entry.function) ? entry.function : null;
        const name =
            cleanSingleLine(
                scalarText(fn?.name ?? firstPresent(entry, ["name", "toolName"]))
            ) || "tool";
        const rawId = firstPresent(entry, ["id", "toolCallId", "tool_call_id"]);
        const id = sanitizeCallId(rawId) ?? `call_generated_${index}`;
        const argsRaw = fn && fn.arguments !== undefined
            ? fn.arguments
            : firstPresent(entry, ["arguments", "args"]);
        calls.push({ id, name, argsText: formatToolArgs(argsRaw), status: "pending" });
    });
    return calls;
}

/**
 * Convert a committed transcript (user/assistant/tool messages in the
 * aiChat AIMessage shape, supplied as `unknown`) into ordered render
 * items. Tool results pair to the oldest unpaired call with the same
 * `tool_call_id` (status "done", raw result text kept as `resultText`);
 * unpaired calls stay "pending"; orphan/duplicate results become
 * standalone "tool-result" items. Malformed entries are skipped or
 * repaired (missing call ids generated as `call_generated_<index>`,
 * missing tool names as "tool", non-string tool results coerced), and
 * system messages are skipped. The input is never mutated.
 */
export function timelineItemsFromMessages(messages: unknown): TimelineItem[] {
    if (!Array.isArray(messages)) return [];
    const items: TimelineItem[] = [];
    const pendingById = new Map<string, TimelineToolCall[]>();

    const enqueue = (call: TimelineToolCall): void => {
        const queue = pendingById.get(call.id);
        if (queue) queue.push(call);
        else pendingById.set(call.id, [call]);
    };

    for (const message of messages) {
        if (!isRecord(message)) continue;
        const role = typeof message.role === "string" ? message.role : "";
        if (role === "user") {
            const parsed = parseContentParts(message.content);
            if (!parsed.text && parsed.images.length === 0) continue;
            const item: TimelineItem = { kind: "user", text: parsed.text };
            if (parsed.images.length > 0) item.images = [...parsed.images];
            items.push(item);
        } else if (role === "assistant") {
            const parsed = parseContentParts(message.content);
            const calls = parseTimelineToolCalls(
                message.tool_calls !== undefined ? message.tool_calls : message.toolCalls
            );
            if (calls.length === 0) {
                if (!parsed.text && parsed.images.length === 0) continue;
                const item: TimelineItem = { kind: "assistant", text: parsed.text };
                if (parsed.images.length > 0) item.images = [...parsed.images];
                items.push(item);
            } else {
                const item: TimelineItem = { kind: "tool-call-group", text: parsed.text };
                if (parsed.images.length > 0) item.images = [...parsed.images];
                item.toolCalls = calls;
                items.push(item);
                for (const call of calls) enqueue(call);
            }
        } else if (role === "tool") {
            const parsed = parseToolResultContent(message.content);
            const callId = sanitizeCallId(
                firstPresent(message, ["tool_call_id", "toolCallId"])
            );
            const queue = callId ? pendingById.get(callId) : undefined;
            if (queue && queue.length > 0) {
                const call = queue.shift() as TimelineToolCall;
                call.resultText = parsed.text;
                call.status = "done";
                if (queue.length === 0) pendingById.delete(callId as string);
            } else {
                const item: TimelineItem = { kind: "tool-result", text: parsed.text };
                if (parsed.images.length > 0) item.images = [...parsed.images];
                items.push(item);
            }
        }
        // "system" and unknown roles are not render items: skipped.
    }
    return items;
}

/**
 * Footer counts for a step list: tool steps (`tool-call`/`tool-result`,
 * or a kindless step carrying a tool identity), steps in error (status
 * "error" or kind "error"), denied steps, and the number of distinct
 * valid rounds present. Non-array input and junk entries count as
 * nothing.
 */
export function summarizeAgentRun(steps: readonly AgentStep[]): AgentRunSummary {
    const empty: AgentRunSummary = { toolCount: 0, errorCount: 0, deniedCount: 0, rounds: 0 };
    if (!Array.isArray(steps)) return { ...empty };
    let toolCount = 0;
    let errorCount = 0;
    let deniedCount = 0;
    const rounds = new Set<number>();
    for (const step of steps) {
        if (!isRecord(step)) continue;
        const kind = typeof step.kind === "string" ? step.kind : "";
        const status = typeof step.status === "string" ? step.status : "";
        const hasToolIdentity =
            (typeof step.toolCallId === "string" && step.toolCallId !== "") ||
            (typeof step.toolName === "string" && step.toolName !== "");
        if (kind === "tool-call" || kind === "tool-result" || (kind === "" && hasToolIdentity)) {
            toolCount += 1;
        }
        if (status === "error" || kind === "error") errorCount += 1;
        if (status === "denied") deniedCount += 1;
        const round = sanitizeRound(step.round);
        if (round !== undefined) rounds.add(round);
    }
    return { toolCount, errorCount, deniedCount, rounds: rounds.size };
}
