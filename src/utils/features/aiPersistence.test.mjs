import { test } from "node:test";
import assert from "node:assert/strict";
import {
    parseStoredAiSettings,
    serializeStoredAiSettings,
    sanitizeStoredAiHistory,
    serializeStoredAiHistory,
    parseStoredAiHistory,
    MAX_STORED_HISTORY_BYTES,
    MAX_STORED_MESSAGES,
} from "./aiPersistence.ts";

test("settings round-trip and repair", () => {
    const json = serializeStoredAiSettings({ baseUrl: "https://api.example/v1", model: "m1", agentMode: true, draft: "hi" });
    assert.deepEqual(parseStoredAiSettings(json), { baseUrl: "https://api.example/v1", model: "m1", agentMode: true, draft: "hi" });
    assert.deepEqual(parseStoredAiSettings({ baseUrl: 42, model: null, agentMode: "yes", draft: [] }), { baseUrl: "", model: "", agentMode: false, draft: "" });
    assert.equal(parseStoredAiSettings("not json"), null);
    assert.equal(parseStoredAiSettings(null), null);
    assert.ok(parseStoredAiSettings({ draft: "x".repeat(100_000) }).draft.length === 32_000);
});

test("history sanitize drops system/junk/empty and caps count", () => {
    const out = sanitizeStoredAiHistory([
        { role: "system", content: "secret prompt" },
        { role: "user", content: "hello" },
        { role: "assistant", content: "" },
        { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "click", arguments: "{\"ref\":3}" } }] },
        { role: "tool", tool_call_id: "c1", content: "\"clicked\"" },
        "junk",
        { role: "user" },
    ]);
    assert.deepEqual(out.map((m) => m.role), ["user", "assistant", "tool"]);
    assert.equal(out[1].tool_calls[0].function.name, "click");
    assert.equal(out[2].tool_call_id, "c1");

    const many = sanitizeStoredAiHistory(Array.from({ length: 250 }, (_, i) => ({ role: "user", content: `m${i}` })));
    assert.equal(many.length, MAX_STORED_MESSAGES);
    assert.equal(many.at(-1).content, "m249");
});

test("oversized images are dropped, small ones kept", () => {
    const small = "data:image/png;base64,AAAA";
    const huge = `data:image/png;base64,${"A".repeat(400_000)}`;
    const out = sanitizeStoredAiHistory([
        { role: "user", content: [{ type: "text", text: "look" }, { type: "image_url", image_url: { url: small } }] },
        { role: "user", content: [{ type: "text", text: "big" }, { type: "image_url", image_url: { url: huge } }] },
        { role: "user", content: [{ type: "image_url", image_url: { url: huge } }] },
    ]);
    assert.equal(out.length, 2, "image-only oversized message dropped");
    assert.equal(out[0].content.length, 2, "small image kept");
    assert.deepEqual(out[1].content, [{ type: "text", text: "big" }]);
});

test("serialize respects byte budget dropping oldest; parse repairs", () => {
    const messages = Array.from({ length: 40 }, (_, i) => ({ role: "user", content: `msg${i}-${"x".repeat(60_000)}` }));
    const json = serializeStoredAiHistory(messages);
    assert.ok(json.length <= MAX_STORED_HISTORY_BYTES, `stored ${json.length} bytes`);
    const parsed = parseStoredAiHistory(json);
    assert.ok(parsed.length >= 1 && parsed.length < 40);
    assert.equal(parsed.at(-1).content.startsWith("msg39-"), true, "newest kept");

    assert.deepEqual(parseStoredAiHistory("junk"), []);
    assert.deepEqual(parseStoredAiHistory(null), []);
    assert.equal(serializeStoredAiHistory([]), "[]");
});
