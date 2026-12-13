import { test } from "node:test";
import assert from "node:assert/strict";
import {
    buildElementCodeMessages,
    extractGeneratedCode,
    sanitizeElementCodeContext,
    sanitizeElementCodeKind,
    sanitizeElementCodePrompt,
    MAX_CONTEXT_ATTRIBUTES,
    MAX_CONTEXT_HTML_LENGTH,
    MAX_GENERATED_CODE_LENGTH,
} from "./aiElementCode.ts";

const context = {
    tagName: "DIV",
    id: "card",
    className: "box  promo",
    attributes: { id: "card", class: "box promo", "data-x": "1" },
    outerHTML: '<div id="card" class="box promo">Hello</div>',
    text: "Hello",
    url: "https://example.com/page",
};

test("kind and prompt sanitizers", () => {
    assert.equal(sanitizeElementCodeKind("css"), "css");
    assert.equal(sanitizeElementCodeKind("html"), "html");
    assert.equal(sanitizeElementCodeKind("javascript"), "javascript");
    assert.equal(sanitizeElementCodeKind("CSS"), "css", "unknown case falls back to css");
    assert.equal(sanitizeElementCodeKind(undefined), "css");
    assert.equal(sanitizeElementCodePrompt("  make it   round\nplease "), "make it round please");
    assert.equal(sanitizeElementCodePrompt(42), "");
    assert.ok(sanitizeElementCodePrompt("x".repeat(5000)).length === 1000);
});

test("context sanitizer caps and repairs", () => {
    const clean = sanitizeElementCodeContext(context);
    assert.equal(clean.tagName, "div");
    assert.equal(clean.id, "card");
    assert.deepEqual(Object.keys(clean.attributes), ["id", "class", "data-x"]);

    const junk = sanitizeElementCodeContext(null);
    assert.equal(junk.tagName, "element");
    assert.equal(junk.outerHTML, "");

    const huge = sanitizeElementCodeContext({
        outerHTML: "x".repeat(MAX_CONTEXT_HTML_LENGTH + 500),
        attributes: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`a${i}`, "v".repeat(500)])),
    });
    assert.equal(huge.outerHTML.length, MAX_CONTEXT_HTML_LENGTH);
    assert.equal(Object.keys(huge.attributes).length, MAX_CONTEXT_ATTRIBUTES);
    assert.ok(Object.values(huge.attributes).every((v) => v.length <= 200));
});

test("messages pin the fenced reply shape and embed context", () => {
    const [system, user] = buildElementCodeMessages({ prompt: "rounded card shadow", kind: "css", context });
    assert.equal(system.role, "system");
    assert.match(system.content, /ONLY a single fenced code block tagged css/);
    assert.match(system.content, /\$0|will match|outerHTML/);
    assert.equal(user.role, "user");
    assert.match(user.content, /rounded card shadow/);
    assert.match(user.content, /<div> id="card"/);
    assert.match(user.content, /data-x="1"/);
    assert.match(user.content, /https:\/\/example\.com\/page/);
    assert.match(user.content, /<div id="card" class="box promo">Hello<\/div>/);

    const js = buildElementCodeMessages({ prompt: "", kind: "javascript", context: null });
    assert.match(js[0].content, /\$0/);
    assert.match(js[1].content, /no specific request/);
});

test("extraction: first fence wins, language normalized, caps applied", () => {
    const fenced = extractGeneratedCode("Here you go:\n```CSS\n.box{color:red}\n```\nDone", "css");
    assert.equal(fenced.code, ".box{color:red}");
    assert.equal(fenced.language, "css");

    const untagged = extractGeneratedCode("```\nlet x = 1;\n```", "javascript");
    assert.equal(untagged.code, "let x = 1;");
    assert.equal(untagged.language, "javascript", "missing tag defaults to requested kind");

    const plain = extractGeneratedCode("  .a { color: blue; }  ", "css");
    assert.equal(plain.code, ".a { color: blue; }");

    const multi = extractGeneratedCode("```css\n.a{}\n```\n```css\n.b{}\n```", "css");
    assert.equal(multi.code, ".a{}", "first fence wins");

    assert.equal(extractGeneratedCode("", "css").code, "");
    assert.equal(extractGeneratedCode(undefined, "css").code, "");
    assert.ok(extractGeneratedCode("x".repeat(MAX_GENERATED_CODE_LENGTH + 100), "css").code.length === MAX_GENERATED_CODE_LENGTH);
});
