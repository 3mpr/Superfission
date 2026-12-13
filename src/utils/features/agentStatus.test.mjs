import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_SPINNER_FPS,
    MAX_MODEL_LABEL_LENGTH,
    SPINNER_FRAMES,
    buildApprovalCopy,
    formatAgentStatus,
    formatElapsed,
    formatRoundLabel,
    shortenModelLabel,
    spinnerFrameAt,
} from "./agentStatus.ts";

const READY = { text: "Ready", busy: false, tone: "idle" };

test("formatAgentStatus: phase matrix copy", () => {
    assert.deepEqual(formatAgentStatus({ phase: "idle" }), READY);
    assert.deepEqual(formatAgentStatus({ phase: "loading-models" }), {
        text: "Loading models…",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "waiting" }), {
        text: "Waiting for model…",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "thinking" }), {
        text: "Thinking…",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "thinking", round: 2, maxRounds: 10 }), {
        text: "Round 2/10 · thinking",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "thinking", round: 3 }), {
        text: "Round 3 · thinking",
        busy: true,
        tone: "busy",
    });
    // Spec example, exact.
    assert.deepEqual(formatAgentStatus({ phase: "tool", toolName: "navigate", round: 2, maxRounds: 10 }), {
        text: "Round 2/10 · running navigate",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "tool", toolName: "navigate" }), {
        text: "Running navigate…",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "tool" }), {
        text: "Running tool…",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "tool", round: 3, maxRounds: 10 }), {
        text: "Round 3/10 · running tool…",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "approval" }), {
        text: "Approval needed",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "approval", toolName: "navigate" }), {
        text: "Approval needed · navigate",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "approval", toolName: "click", round: 2, maxRounds: 10 }), {
        text: "Round 2/10 · Approval needed · click",
        busy: true,
        tone: "busy",
    });
    assert.deepEqual(formatAgentStatus({ phase: "done" }), {
        text: "Done",
        busy: false,
        tone: "success",
    });
    assert.deepEqual(formatAgentStatus({ phase: "error" }), {
        text: "Something went wrong",
        busy: false,
        tone: "error",
    });
});

test("formatAgentStatus: invalid input -> idle ready copy, never throws", () => {
    for (const junk of [null, undefined, 42, "tool", true, [], {}, { phase: "bogus" }, { phase: 42 }, { toolName: "navigate" }]) {
        assert.deepEqual(formatAgentStatus(junk), READY, String(junk));
    }
    // Phase matching is case-insensitive and tolerates "_" separators.
    assert.deepEqual(formatAgentStatus({ phase: "TOOL", toolName: "navigate" }), {
        text: "Running navigate…",
        busy: true,
        tone: "busy",
    });
    assert.equal(formatAgentStatus({ phase: "loading_models" }).text, "Loading models…");
    // Tool names are trimmed and reduced to their first token; junk is dropped.
    assert.equal(formatAgentStatus({ phase: "tool", toolName: "  navigate  " }).text, "Running navigate…");
    assert.equal(formatAgentStatus({ phase: "tool", toolName: "navigate now" }).text, "Running navigate…");
    assert.equal(formatAgentStatus({ phase: "tool", toolName: 42 }).text, "Running tool…");
    assert.equal(formatAgentStatus({ phase: "tool", toolName: "   " }).text, "Running tool…");
    const longTool = formatAgentStatus({ phase: "tool", toolName: "x".repeat(50) }).text;
    assert.equal(longTool, `Running ${"x".repeat(32)}…`);
});

test("formatAgentStatus: elapsed suffix and reserved jan option", () => {
    // Spec example shape.
    assert.equal(formatAgentStatus({ phase: "done", elapsedMs: 7000 }).text, "Done · Elapsed 0:07");
    assert.equal(formatAgentStatus({ phase: "waiting", elapsedMs: 7000 }).text, "Waiting for model… · Elapsed 0:07");
    assert.equal(
        formatAgentStatus({ phase: "tool", toolName: "navigate", round: 2, maxRounds: 10, elapsedMs: 59000 }).text,
        "Round 2/10 · running navigate · Elapsed 0:59"
    );
    assert.equal(formatAgentStatus({ phase: "error", elapsedMs: 3661000 }).text, "Something went wrong · Elapsed 1:01:01");
    // Sub-second, negative, and junk elapsed values add no suffix.
    for (const elapsedMs of [0, 500, 999, -7000, NaN, Infinity, "7000", null, undefined]) {
        assert.equal(formatAgentStatus({ phase: "waiting", elapsedMs }).text, "Waiting for model…", String(elapsedMs));
    }
    // jan is reserved: accepted, no effect, and junk opts never throw.
    const waiting = { phase: "waiting" };
    assert.deepEqual(formatAgentStatus(waiting, { jan: true }), formatAgentStatus(waiting, { jan: false }));
    assert.deepEqual(formatAgentStatus(waiting, { jan: true }), formatAgentStatus(waiting));
    for (const opts of [null, undefined, "jan", 42, [], { jan: "yes" }]) {
        assert.deepEqual(formatAgentStatus(waiting, opts), { text: "Waiting for model…", busy: true, tone: "busy" }, String(opts));
    }
    // Returned objects are fresh, not a shared reference.
    assert.notEqual(formatAgentStatus(null), formatAgentStatus(null));
});

test("SPINNER_FRAMES / spinnerFrameAt: sequence, wrap, clamps", () => {
    assert.deepEqual(SPINNER_FRAMES, ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]);
    assert.equal(SPINNER_FRAMES.length, 10);
    assert.ok(SPINNER_FRAMES.every((frame) => [...frame].length === 1));
    assert.equal(DEFAULT_SPINNER_FPS, 12);

    // fps=10 gives a clean 100ms frame step.
    assert.equal(spinnerFrameAt(0, 10), SPINNER_FRAMES[0]);
    assert.equal(spinnerFrameAt(99, 10), SPINNER_FRAMES[0]);
    assert.equal(spinnerFrameAt(100, 10), SPINNER_FRAMES[1]);
    assert.equal(spinnerFrameAt(900, 10), SPINNER_FRAMES[9]);
    assert.equal(spinnerFrameAt(1000, 10), SPINNER_FRAMES[0], "wraps after a full cycle");
    assert.equal(spinnerFrameAt(2500, 10), SPINNER_FRAMES[5]);
    assert.equal(spinnerFrameAt(100000, 10), SPINNER_FRAMES[0]);

    // Default fps is 12: index = floor(ms * 12 / 1000).
    assert.equal(spinnerFrameAt(0), SPINNER_FRAMES[0]);
    assert.equal(spinnerFrameAt(250), SPINNER_FRAMES[3]);
    assert.equal(spinnerFrameAt(1000), SPINNER_FRAMES[2]);

    // Negatives and junk clamp to the first frame.
    for (const junk of [-1, -5000, NaN, Infinity, -Infinity, "100", null, undefined, {}, []]) {
        assert.equal(spinnerFrameAt(junk), SPINNER_FRAMES[0], String(junk));
        assert.equal(spinnerFrameAt(junk, 10), SPINNER_FRAMES[0], String(junk));
    }

    // Junk fps falls back to the default; fps clamps to [1, 60].
    assert.equal(spinnerFrameAt(250, 0), spinnerFrameAt(250));
    assert.equal(spinnerFrameAt(250, NaN), spinnerFrameAt(250));
    assert.equal(spinnerFrameAt(250, "fast"), spinnerFrameAt(250));
    assert.equal(spinnerFrameAt(100, 1000), SPINNER_FRAMES[6], "fps clamped to 60: floor(100*60/1000)=6");
    assert.equal(spinnerFrameAt(500, 0.5), SPINNER_FRAMES[0], "fps clamped to 1: floor(500*1/1000)=0");
});

test("formatElapsed: formats and clamps", () => {
    assert.equal(formatElapsed(0), "0:00");
    assert.equal(formatElapsed(7000), "0:07");
    assert.equal(formatElapsed(1999), "0:01", "sub-second remainder floors");
    assert.equal(formatElapsed(59000), "0:59");
    assert.equal(formatElapsed(60000), "1:00");
    assert.equal(formatElapsed(754000), "12:34");
    assert.equal(formatElapsed(3599000), "59:59");
    assert.equal(formatElapsed(3600000), "1:00:00");
    assert.equal(formatElapsed(3661000), "1:01:01");
    assert.equal(formatElapsed(36050000), "10:00:50");
    for (const junk of [-1, -59000, NaN, Infinity, -Infinity, "7000", null, undefined, {}, [], true]) {
        assert.equal(formatElapsed(junk), "0:00", String(junk));
    }
});

test("formatRoundLabel: labels, clamps, junk", () => {
    assert.equal(formatRoundLabel(2, 10), "Round 2/10");
    assert.equal(formatRoundLabel(1, 10), "Round 1/10");
    assert.equal(formatRoundLabel(10, 10), "Round 10/10");
    assert.equal(formatRoundLabel(2), "Round 2");
    assert.equal(formatRoundLabel(2.9, 10.9), "Round 2/10", "floored");
    assert.equal(formatRoundLabel(0, 10), "Round 1/10", "round 0 clamps to the first round");
    assert.equal(formatRoundLabel(0), "Round 1");
    assert.equal(formatRoundLabel(5, 3), "Round 5/5", "max clamps up to the round");
    assert.equal(formatRoundLabel(2, 0), "Round 2", "max 0 means no max");
    assert.equal(formatRoundLabel(2, -3), "Round 2");
    assert.equal(formatRoundLabel(2, "10"), "Round 2", "non-number max is ignored");
    for (const junk of [-1, -0.5, NaN, Infinity, "2", null, undefined, {}, []]) {
        assert.equal(formatRoundLabel(junk, 10), "", String(junk));
    }
    assert.equal(formatRoundLabel(), "");
});

test("shortenModelLabel: trim, empty fallback, middle truncation", () => {
    assert.equal(MAX_MODEL_LABEL_LENGTH, 32);
    assert.equal(shortenModelLabel("gpt-4o"), "gpt-4o");
    assert.equal(shortenModelLabel("  claude-sonnet-4-5  "), "claude-sonnet-4-5");
    assert.equal(shortenModelLabel("my   model\tid"), "my model id");
    for (const empty of ["", "   ", null, undefined, 42, {}, [], true]) {
        assert.equal(shortenModelLabel(empty), "No model", String(empty));
    }
    const exact = "a".repeat(32);
    assert.equal(shortenModelLabel(exact), exact, "exactly at the cap is unchanged");

    // Middle truncation: 16 head chars + "…" + 15 tail chars = 32.
    const pattern = "0123456789".repeat(4); // 40 chars
    const shortened = shortenModelLabel(pattern);
    assert.equal(shortened, "0123456789012345…567890123456789");
    assert.equal([...shortened].length, 32);
    assert.ok(shortened.includes("…"));
    assert.ok(shortened.startsWith(pattern.slice(0, 16)), "prefix preserved");
    assert.ok(shortened.endsWith(pattern.slice(-15)), "suffix preserved");

    const longModel = shortenModelLabel("anthropic/claude-sonnet-4-20250514-very-long-name-here");
    assert.equal([...longModel].length, 32);
    assert.ok(longModel.startsWith("anthropic/claude"));
    assert.ok(longModel.endsWith("long-name-here".slice(-15)));
});

const STANDARD_WHY = "This needs your approval before it runs. Allow once for just this action, or for this tab.";
const SENSITIVE_WHY = "This touches something sensitive, so it always needs your approval. Allow once for just this action.";
const DESTRUCTIVE_WHY =
    "This could delete or change something permanently, so it always needs your approval. Allow once for just this action.";

test("buildApprovalCopy: per-risk copy", () => {
    assert.deepEqual(buildApprovalCopy({ summary: "Click Delete on example.com", host: "example.com", risk: "standard" }), {
        title: "Approval needed",
        body: `Click Delete on example.com. ${STANDARD_WHY}`,
        allowOnce: "Allow once",
        allowTab: "Allow for this tab",
        deny: "Deny",
        riskLabel: "Standard risk",
    });
    assert.deepEqual(buildApprovalCopy({ summary: "Read the saved card", risk: "sensitive" }), {
        title: "Approval needed",
        body: `Read the saved card. ${SENSITIVE_WHY}`,
        allowOnce: "Allow once",
        allowTab: "Always ask for this kind",
        deny: "Deny",
        riskLabel: "Sensitive risk",
    });
    assert.deepEqual(buildApprovalCopy({ summary: "Delete all drafts", risk: "destructive" }), {
        title: "Approval needed",
        body: `Delete all drafts. ${DESTRUCTIVE_WHY}`,
        allowOnce: "Allow once",
        allowTab: "Always ask for this kind",
        deny: "Deny",
        riskLabel: "Destructive risk",
    });
    // Risk matching is case-insensitive; unknown risks are standard.
    assert.equal(buildApprovalCopy({ risk: "SENSITIVE" }).riskLabel, "Sensitive risk");
    assert.equal(buildApprovalCopy({ risk: " Destructive " }).riskLabel, "Destructive risk");
    for (const risk of ["high", "", 42, null, undefined, {}, []]) {
        const copy = buildApprovalCopy({ summary: "Do it", risk });
        assert.equal(copy.riskLabel, "Standard risk", String(risk));
        assert.equal(copy.allowTab, "Allow for this tab", String(risk));
        assert.equal(copy.body, `Do it. ${STANDARD_WHY}`, String(risk));
    }
});

test("buildApprovalCopy: derived headline, cleaning, caps", () => {
    // No summary: headline derives from toolName + host/target.
    assert.equal(
        buildApprovalCopy({ toolName: "navigate", host: "example.com", target: "/next", risk: "standard" }).body,
        `navigate on example.com — /next. ${STANDARD_WHY}`
    );
    assert.equal(buildApprovalCopy({ toolName: "click" }).body, `click. ${STANDARD_WHY}`);
    assert.equal(buildApprovalCopy({ host: "example.com", target: "Delete" }).body, `example.com — Delete. ${STANDARD_WHY}`);
    assert.equal(buildApprovalCopy({ host: "example.com" }).body, `example.com. ${STANDARD_WHY}`);
    // A summary already ending in punctuation does not get a second period.
    assert.equal(buildApprovalCopy({ summary: "Click Delete." }).body, `Click Delete. ${STANDARD_WHY}`);
    assert.equal(buildApprovalCopy({ summary: "Really delete?" }).body, `Really delete? ${STANDARD_WHY}`);

    // Fields are single-line cleaned (plain text for textContent assignment).
    const messy = buildApprovalCopy({ summary: "  Click\n\tDelete\u0007 now <b>please</b>  " });
    assert.equal(messy.body, `Click Delete now <b>please</b>. ${STANDARD_WHY}`);
    assert.ok(!messy.body.includes("\n"));

    // Summary caps at 200 chars before the why-sentence is appended.
    const long = buildApprovalCopy({ summary: "x".repeat(300) });
    assert.equal(long.body.slice(0, 200), "x".repeat(200));
    assert.ok(long.body.endsWith(STANDARD_WHY));
    // Host caps at 80 chars.
    const longHost = buildApprovalCopy({ host: `h${"o".repeat(100)}` });
    assert.ok(longHost.body.startsWith(`h${"o".repeat(79)}.`), "host capped at 80 chars");
});

test("buildApprovalCopy: junk inputs never throw and yield the default copy", () => {
    const expected = {
        title: "Approval needed",
        body: `This action. ${STANDARD_WHY}`,
        allowOnce: "Allow once",
        allowTab: "Allow for this tab",
        deny: "Deny",
        riskLabel: "Standard risk",
    };
    assert.deepEqual(buildApprovalCopy({}), expected);
    for (const junk of [null, undefined, 42, "approve", [], true]) {
        assert.deepEqual(buildApprovalCopy(junk), expected, String(junk));
    }
    assert.deepEqual(
        buildApprovalCopy({ summary: 42, host: {}, target: [], toolName: null, risk: {} }),
        expected,
        "junk fields"
    );
    assert.deepEqual(buildApprovalCopy({ summary: "   ", host: "", target: 7, toolName: " " }), expected, "blank fields");
    // Junk toolName is dropped from the derived headline.
    assert.equal(buildApprovalCopy({ toolName: 42, host: "example.com" }).body, `example.com. ${STANDARD_WHY}`);
});
