import assert from "node:assert/strict";
import test from "node:test";
import {
    MAX_TOOL_ARGS_LENGTH,
    appendTextStep,
    completeToolStep,
    denyToolStep,
    failToolStep,
    formatToolArgs,
    setStepRunning,
    startToolStep,
    summarizeAgentRun,
    timelineItemsFromMessages,
} from "./agentTimeline.ts";

const clone = (value) => JSON.parse(JSON.stringify(value));

function startedSteps() {
    return startToolStep([], {
        toolName: "click",
        summary: "click(ref=3)",
        callId: "call_1",
        round: 0,
        now: 1000,
        id: "s1",
    });
}

test("startToolStep creates a running tool-call step with exact fields", () => {
    const steps = startedSteps();
    assert.deepEqual(steps, [
        {
            id: "s1",
            kind: "tool-call",
            status: "running",
            title: "click(ref=3)",
            toolName: "click",
            toolCallId: "call_1",
            round: 0,
            createdAt: 1000,
        },
    ]);
    // Title falls back to the tool name, then to a generic label.
    const byName = startToolStep([], { toolName: "read_tab", callId: "c2", now: 5, id: "s2" });
    assert.equal(byName[0].title, "read_tab");
    assert.equal(byName[0].status, "running");
    assert.equal("argsText" in byName[0], false);
    const bare = startToolStep([], { now: 7, id: "s3" });
    assert.equal(bare[0].title, "Tool call");
    assert.equal("toolName" in bare[0], false);
    assert.equal("toolCallId" in bare[0], false);
    assert.equal("round" in bare[0], false);
});

test("startToolStep formats argsText and never reads the wall clock", () => {
    const steps = startToolStep([], {
        toolName: "navigate",
        argsText: '{"url":"https://example.com/next"}',
        callId: "c9",
        now: 42,
        id: "s9",
    });
    assert.equal(steps[0].argsText, "url=https://example.com/next");
    assert.equal(steps[0].title, "navigate");
    // No injected now -> createdAt 0 (never Date.now()).
    const noClock = startToolStep([], { toolName: "scroll", callId: "c10", id: "s10" });
    assert.equal(noClock[0].createdAt, 0);
    const badClock = startToolStep([], { toolName: "scroll", now: -5, id: "s11" });
    assert.equal(badClock[0].createdAt, 0);
});

test("startToolStep generates deterministic, unique ids without an explicit id", () => {
    const input = { toolName: "click", callId: "call_1", now: 1000 };
    const first = startToolStep([], input);
    const again = startToolStep([], input);
    assert.equal(first[0].id, again[0].id, "same injected inputs -> same generated id");
    assert.equal(typeof first[0].id, "string");
    assert.ok(first[0].id.length > 0);
    // Sequential appends at the same `now` stay unique.
    const second = startToolStep(first, { toolName: "click", callId: "call_1", now: 1000 });
    assert.notEqual(second[1].id, first[0].id);
    // An injected counter feeds the generated id.
    const counted = startToolStep([], { ...input, counter: 7 });
    assert.ok(counted[0].id.includes("7"), counted[0].id);
    // A bogus explicit id falls back to a generated one.
    const bogus = startToolStep([], { ...input, id: "has space" });
    assert.notEqual(bogus[0].id, "has space");
});

test("startToolStep/appendTextStep return new arrays and never mutate input", () => {
    const empty = [];
    const one = startToolStep(empty, { toolName: "click", callId: "c1", now: 1, id: "a" });
    assert.deepEqual(empty, []);
    assert.notEqual(one, empty);
    const snapshot = clone(one);
    const two = appendTextStep(one, "hello", 2, "b");
    assert.deepEqual(one, snapshot, "input step list unchanged");
    assert.notEqual(two, one);
    assert.equal(two[0], one[0], "existing step references are reused");
    assert.equal(two.length, 2);
});

test("completeToolStep marks done with verbatim resultText, immutably", () => {
    const steps = startedSteps();
    const snapshot = clone(steps);
    const done = completeToolStep(steps, "call_1", '{"ok":true}', 2000);
    assert.notEqual(done, steps);
    assert.deepEqual(steps, snapshot, "input unchanged");
    assert.notEqual(done[0], steps[0], "changed step is a new object");
    assert.deepEqual(done[0], {
        id: "s1",
        kind: "tool-call",
        status: "done",
        title: "click(ref=3)",
        toolName: "click",
        toolCallId: "call_1",
        resultText: '{"ok":true}',
        round: 0,
        createdAt: 1000,
    });
    // Non-string results coerce (objects become compact JSON).
    const objectResult = completeToolStep(steps, "call_1", { ok: true });
    assert.equal(objectResult[0].resultText, '{"ok":true}');
});

test("failToolStep and denyToolStep set error/denied state, immutably", () => {
    const steps = startedSteps();
    const snapshot = clone(steps);
    const failed = failToolStep(steps, "call_1", "tab closed");
    assert.deepEqual(steps, snapshot, "input unchanged");
    assert.equal(failed[0].status, "error");
    assert.equal(failed[0].resultText, "tab closed");
    assert.equal(failed[0].detail, "tab closed");
    assert.equal(failed[0].kind, "tool-call", "kind is preserved");

    const denied = denyToolStep(steps, "call_1");
    assert.equal(denied[0].status, "denied");
    assert.equal(denied[0].resultText, "User denied this action");
    assert.equal(denied[0].detail, "User denied this action");
    assert.deepEqual(steps, snapshot, "input unchanged after deny");
});

test("unknown ids are no-ops returning the same array reference", () => {
    const steps = startedSteps();
    assert.equal(completeToolStep(steps, "nope", "x"), steps);
    assert.equal(failToolStep(steps, "nope", "x"), steps);
    assert.equal(denyToolStep(steps, "nope"), steps);
    assert.equal(setStepRunning(steps, "nope"), steps);
    assert.equal(completeToolStep(steps, "", "x"), steps, "empty id matches nothing");
    assert.deepEqual(steps, startedSteps(), "contents untouched");
});

test("setStepRunning flips a finished step by call id or step id", () => {
    const done = completeToolStep(startedSteps(), "call_1", "ok");
    const byCall = setStepRunning(done, "call_1");
    assert.equal(byCall[0].status, "running");
    assert.equal(done[0].status, "done", "input unchanged");
    assert.notEqual(byCall[0], done[0]);

    const byId = setStepRunning(done, "s1");
    assert.equal(byId[0].status, "running");

    const running = startedSteps();
    assert.equal(setStepRunning(running, "call_1"), running, "already running is a no-op");
});

test("appendTextStep: positional and object forms, derived titles, details", () => {
    const positional = appendTextStep([], "hello world", 100, "t1");
    assert.deepEqual(positional, [
        { id: "t1", kind: "text", status: "done", title: "hello world", createdAt: 100 },
    ]);

    const objectForm = appendTextStep([], { text: "First line\nsecond line", now: 200, id: "t2" });
    assert.equal(objectForm[0].title, "First line");
    assert.equal(objectForm[0].detail, "First line\nsecond line");
    assert.equal(objectForm[0].createdAt, 200);

    const explicit = appendTextStep([], {
        title: "Reply",
        text: "full body here",
        now: 300,
        id: "t3",
        round: 1,
    });
    assert.equal(explicit[0].title, "Reply");
    assert.equal(explicit[0].detail, "full body here");
    assert.equal(explicit[0].round, 1);

    // Kind-specific defaults: approval waits, error is already an error.
    const approval = appendTextStep([], { kind: "approval", title: "Approve click?", now: 1, id: "a1" });
    assert.equal(approval[0].status, "pending");
    const error = appendTextStep([], { kind: "error", text: "boom", now: 1, id: "e1" });
    assert.equal(error[0].status, "error");
    assert.equal(error[0].title, "boom");

    // Generated ids are unique across sequential appends at the same now.
    let steps = appendTextStep([], "one", 50);
    steps = appendTextStep(steps, "two", 50);
    assert.notEqual(steps[0].id, steps[1].id);
});

test("formatToolArgs summarizes JSON objects as single-line key=value", () => {
    assert.equal(
        formatToolArgs('{"ref":3,"url":"https://example.com"}'),
        "ref=3, url=https://example.com"
    );
    // summarizeToolCall key order: ref, url, amount, value, text first.
    assert.equal(formatToolArgs({ value: "hi there", amount: 10 }), "amount=10, value=hi there");
    assert.equal(formatToolArgs('{"ref":[1,2],"ok":true,"x":null}'), "ref=[1,2], ok=true, x=null");
    assert.equal(formatToolArgs('{"a":{"b":1}}'), 'a={"b":1}');
    // Sensitive keys are redacted, mirroring summarizeToolCall.
    assert.equal(formatToolArgs('{"pin":"1234","ref":1}'), "ref=1, pin=•••");
    assert.equal(formatToolArgs('  {"ref":3}  '), "ref=3");
    assert.equal(formatToolArgs("{}"), "");
    assert.equal(formatToolArgs(""), "");
    assert.equal(formatToolArgs(null), "");
    assert.equal(formatToolArgs(undefined), "");
});

test("formatToolArgs passes arrays/bad JSON/scalars through collapsed and capped", () => {
    assert.equal(formatToolArgs("[1, 2, 3]"), "[1, 2, 3]");
    assert.equal(formatToolArgs("not json {oops"), "not json {oops");
    assert.equal(formatToolArgs("a\n\n  b\tc"), "a b c");
    assert.equal(formatToolArgs("42"), "42");
    assert.equal(formatToolArgs(42), "42");

    const longRaw = formatToolArgs("x".repeat(500));
    assert.equal(longRaw.length, MAX_TOOL_ARGS_LENGTH);
    assert.ok(longRaw.endsWith("…"));

    const longValue = formatToolArgs(JSON.stringify({ value: "y".repeat(500) }));
    assert.ok(longValue.length <= MAX_TOOL_ARGS_LENGTH, longValue);
    assert.ok(longValue.endsWith("…"));
});

test("timelineItemsFromMessages pairs results to calls by tool_call_id, in order", () => {
    const messages = [
        { role: "user", content: "Open example and click" },
        {
            role: "assistant",
            content: "",
            tool_calls: [
                {
                    id: "c1",
                    type: "function",
                    function: { name: "click", arguments: '{"ref":3}' },
                },
                {
                    id: "c2",
                    type: "function",
                    function: { name: "read_tab", arguments: "{}" },
                },
            ],
        },
        // Results arrive out of call order; pairing is by id, not position.
        { role: "tool", tool_call_id: "c2", content: '{"title":"Example"}' },
        { role: "tool", tool_call_id: "c1", content: '{"ok":true}' },
        { role: "assistant", content: "Done clicking." },
    ];
    const snapshot = clone(messages);
    const items = timelineItemsFromMessages(messages);
    assert.deepEqual(messages, snapshot, "input transcript is not mutated");
    assert.deepEqual(items, [
        { kind: "user", text: "Open example and click" },
        {
            kind: "tool-call-group",
            text: "",
            toolCalls: [
                { id: "c1", name: "click", argsText: "ref=3", resultText: '{"ok":true}', status: "done" },
                { id: "c2", name: "read_tab", argsText: "", resultText: '{"title":"Example"}', status: "done" },
            ],
        },
        { kind: "assistant", text: "Done clicking." },
    ]);
});

test("timeline: assistant text + tool_calls keeps both; missing result stays pending", () => {
    const items = timelineItemsFromMessages([
        {
            role: "assistant",
            content: "Let me navigate there.",
            tool_calls: [
                {
                    id: "c9",
                    type: "function",
                    function: { name: "navigate", arguments: '{"url":"https://example.com/"}' },
                },
            ],
        },
    ]);
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, "tool-call-group");
    assert.equal(items[0].text, "Let me navigate there.");
    assert.deepEqual(items[0].toolCalls, [
        { id: "c9", name: "navigate", argsText: "url=https://example.com/", status: "pending" },
    ]);
    assert.equal("resultText" in items[0].toolCalls[0], false, "no resultText key while unpaired");
});

test("timeline: orphan and duplicate results become standalone tool-result items", () => {
    const items = timelineItemsFromMessages([
        { role: "tool", tool_call_id: "ghost", content: "orphan result" },
        {
            role: "assistant",
            content: "",
            tool_calls: [
                { id: "c1", type: "function", function: { name: "click", arguments: '{"ref":1}' } },
            ],
        },
        { role: "tool", tool_call_id: "c1", content: "first" },
        { role: "tool", tool_call_id: "c1", content: "duplicate" },
        { role: "tool", content: "no id at all" },
    ]);
    assert.deepEqual(items, [
        { kind: "tool-result", text: "orphan result" },
        {
            kind: "tool-call-group",
            text: "",
            toolCalls: [
                { id: "c1", name: "click", argsText: "ref=1", resultText: "first", status: "done" },
            ],
        },
        { kind: "tool-result", text: "duplicate" },
        { kind: "tool-result", text: "no id at all" },
    ]);
});

test("timeline: image-part user messages carry images and joined text", () => {
    const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const items = timelineItemsFromMessages([
        {
            role: "user",
            content: [
                { type: "text", text: "What is in this tab?" },
                { type: "image_url", image_url: { url: dataUrl } },
            ],
        },
        {
            role: "user",
            content: [{ type: "image_url", image_url: { url: dataUrl } }],
        },
    ]);
    assert.deepEqual(items, [
        { kind: "user", text: "What is in this tab?", images: [dataUrl] },
        { kind: "user", text: "", images: [dataUrl] },
    ]);
});

test("timeline: malformed entries are skipped or repaired, never thrown", () => {
    assert.deepEqual(timelineItemsFromMessages(null), []);
    assert.deepEqual(timelineItemsFromMessages("nope"), []);
    assert.deepEqual(timelineItemsFromMessages({}), []);

    const items = timelineItemsFromMessages([
        null,
        42,
        "str",
        ["array"],
        { role: "bogus", content: "x" },
        { role: "system", content: "request-scoped prompt" },
        { role: "user" },
        { role: "assistant", content: "" },
        {
            role: "assistant",
            content: "kept",
            tool_calls: [
                null,
                { function: { arguments: '{"ref":1}' } },
                { id: "c2", name: "fill", arguments: { ref: 2, value: "x" } },
            ],
        },
        { role: "tool", tool_call_id: "c2", content: [{ type: "text", text: "filled" }] },
    ]);
    assert.deepEqual(items, [
        {
            kind: "tool-call-group",
            text: "kept",
            toolCalls: [
                { id: "call_generated_1", name: "tool", argsText: "ref=1", status: "pending" },
                { id: "c2", name: "fill", argsText: "ref=2, value=x", resultText: "filled", status: "done" },
            ],
        },
    ]);
});

test("summarizeAgentRun counts tools, errors, denials, and distinct rounds", () => {
    let steps = [];
    steps = startToolStep(steps, { toolName: "click", callId: "c1", round: 0, now: 1, id: "1" });
    steps = completeToolStep(steps, "c1", "ok");
    steps = startToolStep(steps, { toolName: "fill", callId: "c2", round: 0, now: 2, id: "2" });
    steps = failToolStep(steps, "c2", "no field");
    steps = startToolStep(steps, { toolName: "navigate", callId: "c3", round: 1, now: 3, id: "3" });
    steps = denyToolStep(steps, "c3");
    steps = appendTextStep(steps, { text: "done", round: 1, now: 4, id: "4" });
    steps = appendTextStep(steps, { kind: "approval", title: "Waiting", status: "pending", now: 5, id: "5" });

    assert.deepEqual(summarizeAgentRun(steps), {
        toolCount: 3,
        errorCount: 1,
        deniedCount: 1,
        rounds: 2,
    });

    // A kind:"error" step counts as an error even without a tool identity.
    const withError = appendTextStep(steps, { kind: "error", text: "boom", now: 6, id: "6" });
    assert.deepEqual(summarizeAgentRun(withError), {
        toolCount: 3,
        errorCount: 2,
        deniedCount: 1,
        rounds: 2,
    });

    assert.deepEqual(summarizeAgentRun([]), { toolCount: 0, errorCount: 0, deniedCount: 0, rounds: 0 });
    assert.deepEqual(summarizeAgentRun(null), { toolCount: 0, errorCount: 0, deniedCount: 0, rounds: 0 });
    assert.deepEqual(summarizeAgentRun([null, 42, "junk"]), {
        toolCount: 0,
        errorCount: 0,
        deniedCount: 0,
        rounds: 0,
    });
    // Rounds are the distinct round values present (0 and 2 -> 2 rounds).
    const sparse = [
        { id: "a", kind: "tool-call", status: "done", title: "x", round: 0, createdAt: 0 },
        { id: "b", kind: "tool-call", status: "done", title: "y", round: 2, createdAt: 0 },
    ];
    assert.deepEqual(summarizeAgentRun(sparse), {
        toolCount: 2,
        errorCount: 0,
        deniedCount: 0,
        rounds: 2,
    });
});
