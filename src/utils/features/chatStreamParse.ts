/**
 * Incremental parser for OpenAI-compatible chat-completion SSE streams.
 *
 * Pure and standalone: no imports, no DOM, no I/O. Callers feed decoded
 * text (already run through a streaming `TextDecoder`) in arbitrary
 * chunks and get back the events completed by each chunk.
 *
 * Exact semantics:
 * - Lines may end with `\n`, `\r\n`, or a lone `\r`. A trailing `\r` at
 *   the end of a `push()` chunk is held back, because the next chunk
 *   might start with the `\n` of a `\r\n` pair split across chunks.
 *   A single leading U+FEFF (BOM) at the very start of the stream is
 *   stripped.
 * - Server-sent-event framing, minimally per spec: an event is
 *   dispatched on a blank line. Consecutive `data:` lines belonging to
 *   one event are joined with `"\n"` before parsing, so a JSON payload
 *   split across `data:` lines at a token boundary still parses. A
 *   bare `data` line (no colon) counts as a data line with an empty
 *   value. One leading space after the `data:` colon is removed, per
 *   spec. Comment lines (starting with `:`), other fields (`event:`,
 *   `id:`, `retry:`, ...), and lines with no colon (other than bare
 *   `data`) are ignored: they neither dispatch nor clear pending data.
 * - A dispatched payload whose trimmed text is `[DONE]` completes the
 *   stream (see the `done` rule below). Any other payload is parsed
 *   with `JSON.parse`; malformed JSON, non-object payloads, and
 *   payloads without a usable `choices[0]` are skipped silently. This
 *   parser never throws on provider input.
 * - Only `choices[0]` is read. The delta source is `choices[0].delta`
 *   when that is an object, otherwise `choices[0].message` when that
 *   is an object (a tolerance for providers that stream `message`
 *   chunks), otherwise no content/tool events are produced.
 *   - Content: a non-empty string `delta.content` yields one
 *     `{ type: "content", text }` event. An array `delta.content`
 *     yields one content event whose text is the concatenation of the
 *     `text` string of every part that is an object with a string
 *     `text` property (part `type` is not checked); the event is
 *     emitted only when that concatenation is non-empty. Any other
 *     content shape yields no content event.
 *   - Tool calls: each object entry of a `delta.tool_calls` array
 *     yields one `{ type: "toolCall", index, ... }` event, in array
 *     order, even when it carries no usable optional fields.
 *     `index` is the entry's `index` when it is a non-negative
 *     integer, otherwise the entry's position in the `tool_calls`
 *     array. `id` is included only when `entry.id` is a non-empty
 *     string; `name` only when `entry.function.name` is a non-empty
 *     string; `argumentsDelta` only when `entry.function.arguments`
 *     is a non-empty string. Non-object entries are skipped.
 *   - Finish: a non-empty (after trimming) string
 *     `choices[0].finish_reason` completes the stream with that value
 *     carried as `finishReason`.
 * - Event order within one payload is: content, then tool calls,
 *   then `done`.
 * - `done` is emitted exactly once: by the first dispatched payload
 *   that either carries `finish_reason` or is `[DONE]`, whichever
 *   comes first. A `done` caused by `[DONE]` has no `finishReason`
 *   property. Once `done` has been emitted, every later payload is
 *   ignored (no further events of any type).
 * - `finish()` flushes the parser: it processes any trailing partial
 *   line (and a trailing `\r`-terminated line) as a complete line,
 *   then dispatches any pending accumulated `data:` lines even
 *   without a trailing blank line, returning all resulting events in
 *   order — including a `done` event when the flushed payload is
 *   `[DONE]` or carries `finish_reason`. If neither was ever seen,
 *   `finish()` invents no `done`. `finish()` is idempotent — second
 *   and later calls return `[]` — and `push()` after `finish()`
 *   returns `[]`.
 */

export type ChatStreamEvent =
    | { type: "content"; text: string }
    | {
          type: "toolCall";
          index: number;
          id?: string;
          name?: string;
          argumentsDelta?: string;
      }
    | { type: "done"; finishReason?: string };

export interface ChatStreamParser {
    push(chunk: string): ChatStreamEvent[];
    finish(): ChatStreamEvent[];
}

/** Per-turn bound mirrored from `parseChatTurn` in `../aiChat.ts`. */
export const MAX_STREAMED_TOOL_CALLS_PER_TURN = 8;

export interface AssembledStreamedToolCall {
    id: string;
    name: string;
    /** Concatenation of every `argumentsDelta` for this call, in order. */
    argsText: string;
    /**
     * `JSON.parse(argsText)` when that yields a plain object, else `{}` —
     * the same tolerance `parseChatTurn` applies to a non-streamed
     * `function.arguments` string (parse failure, arrays, and scalars
     * all become `{}`).
     */
    args: Record<string, unknown>;
}

export interface AssembledStreamedTurn {
    /** Concatenation of all content events; `""` when there were none. */
    content: string;
    toolCalls: AssembledStreamedToolCall[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.length > 0;
}

/**
 * Fold a sequence of stream events into a single assistant turn.
 *
 * - `content` is the concatenation of every content event's text.
 * - Tool-call events are grouped by `index`, preserving the order in
 *   which each index first appears. `argsText` concatenates the
 *   group's `argumentsDelta` values in event order. `id` and `name`
 *   are first-wins: the first non-empty (after trimming) string seen
 *   for the group is kept verbatim, and later values are ignored —
 *   unlike arguments, names/ids are not fragment-concatenated.
 * - Groups that never produced a usable name are dropped, mirroring
 *   `parseResponseToolCalls`. A kept group without any id gets
 *   `call_generated_<n>`, where `<n>` is the group's 0-based ordinal
 *   among all groups (before name filtering), mirroring the generated
 *   ids in `parseResponseToolCalls`.
 * - At most `MAX_STREAMED_TOOL_CALLS_PER_TURN` (8) calls are returned,
 *   after name filtering, mirroring the per-turn cap in
 *   `parseChatTurn`.
 * - Malformed events (non-objects, unknown `type`s, tool-call events
 *   without a non-negative integer `index`) are skipped, and a
 *   non-array argument yields an empty turn. Never throws.
 * - `done` events carry no assembled data and are ignored here.
 *   Note `content` is `""` (not `null`) when no text arrived; callers
 *   that need `parseChatTurn`'s `string | null` shape map that
 *   themselves.
 */
export function assembleStreamedTurn(
    events: readonly ChatStreamEvent[],
): AssembledStreamedTurn {
    let content = "";
    const groups = new Map<
        number,
        { id?: string; name?: string; argsText: string; ordinal: number }
    >();
    if (Array.isArray(events)) {
        for (const event of events) {
            if (!isRecord(event)) continue;
            if (event.type === "content") {
                if (typeof event.text === "string") content += event.text;
            } else if (event.type === "toolCall") {
                const index = event.index;
                if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
                    continue;
                }
                let group = groups.get(index);
                if (!group) {
                    group = { argsText: "", ordinal: groups.size };
                    groups.set(index, group);
                }
                if (
                    group.id === undefined &&
                    typeof event.id === "string" &&
                    event.id.trim()
                ) {
                    group.id = event.id;
                }
                if (
                    group.name === undefined &&
                    typeof event.name === "string" &&
                    event.name.trim()
                ) {
                    group.name = event.name;
                }
                if (typeof event.argumentsDelta === "string") {
                    group.argsText += event.argumentsDelta;
                }
            }
            // "done" and unknown types carry no assembled data.
        }
    }
    const toolCalls: AssembledStreamedToolCall[] = [];
    for (const group of groups.values()) {
        if (group.name === undefined) continue;
        let args: Record<string, unknown> = {};
        try {
            const parsed: unknown = JSON.parse(group.argsText);
            if (isRecord(parsed)) args = parsed;
        } catch {
            args = {};
        }
        toolCalls.push({
            id: group.id ?? `call_generated_${group.ordinal}`,
            name: group.name,
            argsText: group.argsText,
            args,
        });
        if (toolCalls.length >= MAX_STREAMED_TOOL_CALLS_PER_TURN) break;
    }
    return { content, toolCalls };
}

export function createChatStreamParser(): ChatStreamParser {
    let buffer = "";
    let dataLines: string[] = [];
    let doneEmitted = false;
    let finished = false;
    let bomChecked = false;

    function emitDone(out: ChatStreamEvent[], finishReason?: string): void {
        if (doneEmitted) return;
        doneEmitted = true;
        out.push(finishReason === undefined ? { type: "done" } : { type: "done", finishReason });
    }

    function dispatchPending(out: ChatStreamEvent[]): void {
        if (dataLines.length === 0) return;
        const payload = dataLines.join("\n");
        dataLines = [];
        if (doneEmitted) return;
        const trimmed = payload.trim();
        if (trimmed === "") return;
        if (trimmed === "[DONE]") {
            emitDone(out);
            return;
        }
        let parsed: unknown;
        try {
            parsed = JSON.parse(payload);
        } catch {
            return;
        }
        if (!isRecord(parsed) || !Array.isArray(parsed.choices) || parsed.choices.length === 0) {
            return;
        }
        const first: unknown = parsed.choices[0];
        if (!isRecord(first)) return;
        const source: Record<string, unknown> | undefined = isRecord(first.delta)
            ? first.delta
            : isRecord(first.message)
              ? first.message
              : undefined;
        if (source) {
            const rawContent = source.content;
            let text = "";
            if (typeof rawContent === "string") {
                text = rawContent;
            } else if (Array.isArray(rawContent)) {
                for (const part of rawContent) {
                    if (isRecord(part) && typeof part.text === "string") {
                        text += part.text;
                    }
                }
            }
            if (text) out.push({ type: "content", text });
            if (Array.isArray(source.tool_calls)) {
                source.tool_calls.forEach((entry, position) => {
                    if (!isRecord(entry)) return;
                    const rawIndex = entry.index;
                    const index =
                        typeof rawIndex === "number" &&
                        Number.isInteger(rawIndex) &&
                        rawIndex >= 0
                            ? rawIndex
                            : position;
                    const event: Extract<ChatStreamEvent, { type: "toolCall" }> = {
                        type: "toolCall",
                        index,
                    };
                    if (isNonEmptyString(entry.id)) event.id = entry.id;
                    const fn = entry.function;
                    if (isRecord(fn)) {
                        if (isNonEmptyString(fn.name)) event.name = fn.name;
                        if (isNonEmptyString(fn.arguments)) {
                            event.argumentsDelta = fn.arguments;
                        }
                    }
                    out.push(event);
                });
            }
        }
        const finishReason = first.finish_reason;
        if (typeof finishReason === "string" && finishReason.trim()) {
            emitDone(out, finishReason);
        }
    }

    function processLine(line: string, out: ChatStreamEvent[]): void {
        if (line === "") {
            dispatchPending(out);
            return;
        }
        if (line.startsWith(":")) return;
        if (line === "data") {
            dataLines.push("");
            return;
        }
        if (line.startsWith("data:")) {
            let value = line.slice("data:".length);
            if (value.startsWith(" ")) value = value.slice(1);
            dataLines.push(value);
            return;
        }
        // event:/id:/retry:/unknown fields and colon-less lines: ignored.
    }

    function takeLines(final: boolean): string[] {
        const lines: string[] = [];
        while (buffer.length > 0) {
            const idxN = buffer.indexOf("\n");
            const idxR = buffer.indexOf("\r");
            let idx = -1;
            if (idxN !== -1 && idxR !== -1) idx = Math.min(idxN, idxR);
            else idx = idxN !== -1 ? idxN : idxR;
            if (idx === -1) break;
            // A trailing "\r" might be half of a "\r\n" split across
            // chunks; hold it (and the partial line) until more input
            // or finish().
            if (buffer[idx] === "\r" && idx === buffer.length - 1 && !final) break;
            const line = buffer.slice(0, idx);
            buffer =
                buffer[idx] === "\r" && buffer[idx + 1] === "\n"
                    ? buffer.slice(idx + 2)
                    : buffer.slice(idx + 1);
            lines.push(line);
        }
        if (final && buffer.length > 0) {
            lines.push(buffer);
            buffer = "";
        }
        return lines;
    }

    return {
        push(chunk: string): ChatStreamEvent[] {
            if (finished) return [];
            if (typeof chunk !== "string" || chunk.length === 0) return [];
            if (!bomChecked) {
                bomChecked = true;
                if (chunk.startsWith("\uFEFF")) chunk = chunk.slice(1);
                if (chunk.length === 0) return [];
            }
            buffer += chunk;
            const out: ChatStreamEvent[] = [];
            for (const line of takeLines(false)) processLine(line, out);
            return out;
        },
        finish(): ChatStreamEvent[] {
            if (finished) return [];
            finished = true;
            const out: ChatStreamEvent[] = [];
            for (const line of takeLines(true)) processLine(line, out);
            dispatchPending(out);
            return out;
        },
    };
}
