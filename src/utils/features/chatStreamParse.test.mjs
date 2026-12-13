import assert from "node:assert/strict";
import test from "node:test";
import {
    MAX_STREAMED_TOOL_CALLS_PER_TURN,
    assembleStreamedTurn,
    createChatStreamParser,
} from "./chatStreamParse.ts";

function sse(payload) {
    return `data: ${typeof payload === "string" ? payload : JSON.stringify(payload)}\n\n`;
}

function contentChunk(text, extra = {}) {
    return { choices: [{ delta: { content: text }, finish_reason: null, ...extra }] };
}

test("parser buffers partial lines and partial JSON across chunks", () => {
    const parser = createChatStreamParser();
    assert.deepEqual(parser.push('data: {"choices":[{"delta":{"con'), []);
    assert.deepEqual(parser.push('tent":"Hel'), []);
    assert.deepEqual(parser.push('lo"},"finish_reason":null}]}\n'), []);
    assert.deepEqual(parser.push("\n"), [{ type: "content", text: "Hello" }]);

    // Split mid-line in the `data:` prefix itself, and mid-CRLF.
    const second = createChatStreamParser();
    assert.deepEqual(second.push("da"), []);
    assert.deepEqual(second.push('ta: {"choices":[{"delta":{"content":"Hi"}}]}\r'), []);
    assert.deepEqual(second.push("\n\r"), []);
    assert.deepEqual(second.push("\n"), [{ type: "content", text: "Hi" }]);
});

test("parser handles CRLF and lone-CR line endings", () => {
    const parser = createChatStreamParser();
    const events = parser.push(
        'data: {"choices":[{"delta":{"content":"A"}}]}\r\n\r\n' +
            'data: {"choices":[{"delta":{"content":"B"}}]}\r\r',
    );
    // The final lone "\r" is held back: it may be half of a "\r\n"
    // blank line split across chunks. The "\n" completing it
    // dispatches the second event.
    assert.deepEqual(events, [{ type: "content", text: "A" }]);
    assert.deepEqual(parser.push("\n"), [{ type: "content", text: "B" }]);
});

test("parser strips a leading BOM", () => {
    const parser = createChatStreamParser();
    const events = parser.push("\uFEFF" + sse(contentChunk("bom")));
    assert.deepEqual(events, [{ type: "content", text: "bom" }]);
});

test("content parses from strings and from parts arrays with text", () => {
    const parser = createChatStreamParser();
    const events = parser.push(
        sse(contentChunk("plain ")) +
            sse({
                choices: [
                    {
                        delta: {
                            content: [
                                { type: "text", text: "part" },
                                { type: "image_url", image_url: { url: "x" } },
                                { text: "-two" },
                                "ignored-string-part",
                                { type: "text", text: 42 },
                            ],
                        },
                    },
                ],
            }) +
            sse(contentChunk("")) +
            sse(contentChunk(null)),
    );
    assert.deepEqual(events, [
        { type: "content", text: "plain " },
        { type: "content", text: "part-two" },
    ]);
});

test("[DONE] emits done exactly once, with no finishReason", () => {
    const parser = createChatStreamParser();
    assert.deepEqual(parser.push(sse(contentChunk("x")) + sse("[DONE]")), [
        { type: "content", text: "x" },
        { type: "done" },
    ]);
    // Payloads after done are ignored entirely.
    assert.deepEqual(parser.push(sse(contentChunk("late")) + sse("[DONE]")), []);
});

test("finish_reason emits done with finishReason, and a later [DONE] adds nothing", () => {
    const parser = createChatStreamParser();
    const events = parser.push(
        sse({
            choices: [{ delta: { content: "end" }, finish_reason: "stop" }],
        }) + sse("[DONE]"),
    );
    assert.deepEqual(events, [
        { type: "content", text: "end" },
        { type: "done", finishReason: "stop" },
    ]);
});

test("finish_reason on a tool-call payload follows the tool events", () => {
    const parser = createChatStreamParser();
    const events = parser.push(
        sse({
            choices: [
                {
                    delta: {
                        tool_calls: [
                            {
                                index: 0,
                                id: "call_1",
                                function: { name: "lookup", arguments: '{"q":"x"}' },
                            },
                        ],
                    },
                    finish_reason: "tool_calls",
                },
            ],
        }),
    );
    assert.deepEqual(events, [
        {
            type: "toolCall",
            index: 0,
            id: "call_1",
            name: "lookup",
            argumentsDelta: '{"q":"x"}',
        },
        { type: "done", finishReason: "tool_calls" },
    ]);
});

test("tool deltas across chunks keep index/id/name and split arguments", () => {
    const parser = createChatStreamParser();
    const events = [
        ...parser.push(
            sse({
                choices: [
                    {
                        delta: {
                            tool_calls: [
                                {
                                    index: 0,
                                    id: "call_1",
                                    function: { name: "lookup", arguments: '{"q":"wea' },
                                },
                            ],
                        },
                    },
                ],
            }),
        ),
        ...parser.push(
            sse({
                choices: [
                    {
                        delta: {
                            tool_calls: [
                                { index: 0, function: { arguments: 'ther"}' } },
                                { index: 1, id: "call_2", function: { name: "other", arguments: "" } },
                            ],
                        },
                    },
                ],
            }),
        ),
    ];
    assert.deepEqual(events, [
        { type: "toolCall", index: 0, id: "call_1", name: "lookup", argumentsDelta: '{"q":"wea' },
        { type: "toolCall", index: 0, argumentsDelta: 'ther"}' },
        // Empty-string arguments are omitted from the event.
        { type: "toolCall", index: 1, id: "call_2", name: "other" },
    ]);
    assert.deepEqual(assembleStreamedTurn(events), {
        content: "",
        toolCalls: [
            { id: "call_1", name: "lookup", argsText: '{"q":"weather"}', args: { q: "weather" } },
            { id: "call_2", name: "other", argsText: "", args: {} },
        ],
    });
});

test("tool_calls entries without a usable index fall back to array position", () => {
    const parser = createChatStreamParser();
    const events = parser.push(
        sse({
            choices: [
                {
                    delta: {
                        tool_calls: [
                            null,
                            { function: { name: "second" } },
                            { index: "nope", id: "call_3", function: { name: "third" } },
                            { index: 7, function: { name: "seven" } },
                        ],
                    },
                },
            ],
        }),
    );
    assert.deepEqual(events, [
        { type: "toolCall", index: 1, name: "second" },
        { type: "toolCall", index: 2, id: "call_3", name: "third" },
        { type: "toolCall", index: 7, name: "seven" },
    ]);
});

test("comments, keepalives, and other SSE fields are ignored", () => {
    const parser = createChatStreamParser();
    const events = parser.push(
        ": ping\n" +
            "event: message\n" +
            "id: 42\n" +
            "retry: 1000\n" +
            "\n" +
            sse(contentChunk("kept")) +
            ": trailing comment\n\n",
    );
    assert.deepEqual(events, [{ type: "content", text: "kept" }]);
});

test("multi-line data payloads are joined with a newline and dispatched on blank line", () => {
    const parser = createChatStreamParser();
    assert.deepEqual(
        parser.push('data: {"choices":[{"delta":\ndata: {"content":"multi"}}]}\n'),
        [],
        "no dispatch before the blank line",
    );
    assert.deepEqual(parser.push("\n"), [{ type: "content", text: "multi" }]);
});

test("malformed JSON lines are skipped and never throw; later valid payloads still parse", () => {
    const parser = createChatStreamParser();
    const events = parser.push(
        sse("{not json") +
            sse("") +
            sse("null") +
            sse("[1,2]") +
            sse('{"nope":true}') +
            sse('{"choices":[]}') +
            sse('{"choices":[null]}') +
            sse(contentChunk("survivor")),
    );
    assert.deepEqual(events, [{ type: "content", text: "survivor" }]);
    // Garbage of any string shape must not throw either.
    assert.doesNotThrow(() => parser.push("\u0000\uFFFD data: [[[}\n\n"));
});

test("finish() flushes a partial final line and pending data without a blank line", () => {
    const parser = createChatStreamParser();
    assert.deepEqual(parser.push('data: {"choices":[{"delta":{"content":"tail"}}]}'), []);
    assert.deepEqual(parser.finish(), [{ type: "content", text: "tail" }]);
    assert.deepEqual(parser.finish(), [], "finish is idempotent");
    assert.deepEqual(parser.push(sse(contentChunk("after"))), [], "push after finish is a no-op");
});

test("finish() flushes a trailing [DONE] with no newline or blank line", () => {
    const parser = createChatStreamParser();
    assert.deepEqual(parser.push(sse(contentChunk("x")) + "data: [DONE]"), [
        { type: "content", text: "x" },
    ]);
    assert.deepEqual(parser.finish(), [{ type: "done" }]);
});

test("finish() invents no done when neither [DONE] nor finish_reason was seen", () => {
    const parser = createChatStreamParser();
    parser.push(sse(contentChunk("x")));
    assert.deepEqual(parser.finish(), []);
});

test("assembleStreamedTurn concatenates content and ignores done/unknown events", () => {
    const turn = assembleStreamedTurn([
        { type: "content", text: "Hel" },
        { type: "done", finishReason: "stop" },
        { type: "mystery", text: "ignored" },
        null,
        "junk",
        { type: "content", text: "lo" },
        { type: "content", text: 42 },
    ]);
    assert.deepEqual(turn, { content: "Hello", toolCalls: [] });
    assert.deepEqual(assembleStreamedTurn(undefined), { content: "", toolCalls: [] });
    assert.deepEqual(assembleStreamedTurn([]), { content: "", toolCalls: [] });
});

test("assembleStreamedTurn groups by index in first-appearance order, first id/name wins", () => {
    const turn = assembleStreamedTurn([
        { type: "toolCall", index: 1, argumentsDelta: '{"b":' },
        { type: "toolCall", index: 0, id: "call_first", name: "alpha", argumentsDelta: '{"a":1}' },
        { type: "toolCall", index: 1, id: "call_1", name: "beta", argumentsDelta: "2}" },
        { type: "toolCall", index: 0, id: "call_ignored", name: "ignored", argumentsDelta: "" },
        { type: "toolCall", index: -1, name: "bad-index" },
        { type: "toolCall", index: 1.5, name: "fractional" },
    ]);
    assert.deepEqual(turn.toolCalls, [
        { id: "call_1", name: "beta", argsText: '{"b":2}', args: { b: 2 } },
        { id: "call_first", name: "alpha", argsText: '{"a":1}', args: { a: 1 } },
    ]);
});

test("assembleStreamedTurn mirrors parseChatTurn args tolerance and naming fallbacks", () => {
    const turn = assembleStreamedTurn([
        { type: "toolCall", index: 0, name: "ok", argumentsDelta: '{"q":"x"}' },
        { type: "toolCall", index: 1, name: "bad-json", argumentsDelta: "not json" },
        { type: "toolCall", index: 2, name: "array-args", argumentsDelta: "[1,2]" },
        { type: "toolCall", index: 3, name: "number-args", argumentsDelta: "123" },
        { type: "toolCall", index: 4, name: "empty-args", argumentsDelta: "" },
        { type: "toolCall", index: 5, argumentsDelta: "{}" },
        { type: "toolCall", index: 6, name: "  ", argumentsDelta: "{}" },
    ]);
    assert.deepEqual(turn.toolCalls, [
        { id: "call_generated_0", name: "ok", argsText: '{"q":"x"}', args: { q: "x" } },
        { id: "call_generated_1", name: "bad-json", argsText: "not json", args: {} },
        { id: "call_generated_2", name: "array-args", argsText: "[1,2]", args: {} },
        { id: "call_generated_3", name: "number-args", argsText: "123", args: {} },
        { id: "call_generated_4", name: "empty-args", argsText: "", args: {} },
    ]);
});

test("assembleStreamedTurn generated ids use the pre-filter group ordinal", () => {
    const turn = assembleStreamedTurn([
        { type: "toolCall", index: 0, argumentsDelta: "{}" },
        { type: "toolCall", index: 1, name: "kept", argumentsDelta: "{}" },
    ]);
    assert.deepEqual(turn.toolCalls, [
        { id: "call_generated_1", name: "kept", argsText: "{}", args: {} },
    ]);
});

test("assembleStreamedTurn caps tool calls per turn at 8 after filtering", () => {
    assert.equal(MAX_STREAMED_TOOL_CALLS_PER_TURN, 8);
    const events = Array.from({ length: 10 }, (_, i) => ({
        type: "toolCall",
        index: i,
        name: `fn_${i}`,
        argumentsDelta: "{}",
    }));
    const turn = assembleStreamedTurn(events);
    assert.equal(turn.toolCalls.length, 8);
    assert.equal(turn.toolCalls[7].name, "fn_7");
});
