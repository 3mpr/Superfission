import assert from "node:assert/strict";
import test from "node:test";
import {
    MAX_MARKDOWN_INPUT_LENGTH,
    extractChatCodeBlocks,
    renderChatMarkdown
} from "./chatMarkdown.ts";

test("plain paragraphs, line breaks, and paragraph splits", () => {
    assert.equal(renderChatMarkdown("Hello world"), "<p>Hello world</p>");
    assert.equal(renderChatMarkdown("one\ntwo\n\nthree"), "<p>one<br>two</p>\n<p>three</p>");
    assert.equal(renderChatMarkdown("  padded  "), "<p>padded</p>");
    for (const bad of [null, undefined, 42, {}, [], true]) {
        assert.equal(renderChatMarkdown(bad), "", String(bad));
    }
    assert.equal(renderChatMarkdown(""), "");
    assert.equal(renderChatMarkdown("  \n\t \n"), "");
});

test("bold, italic (* and _), inline code, and snake_case stays literal", () => {
    assert.equal(
        renderChatMarkdown("**bold** *star* _under_ `code`"),
        '<p><strong>bold</strong> <em>star</em> <em>under</em> <code class="ai-md-code">code</code></p>'
    );
    assert.equal(renderChatMarkdown("a snake_case_name here"), "<p>a snake_case_name here</p>");
    // Inline code content is never emphasis/link transformed.
    const inCode = renderChatMarkdown("`**not bold** [x](https://example.com)`");
    assert.equal(
        inCode,
        '<p><code class="ai-md-code">**not bold** [x](https://example.com)</code></p>'
    );
    assert.ok(!inCode.includes("<strong>") && !inCode.includes("<a "));
    // Whitespace-edged asterisks are not emphasis.
    assert.equal(renderChatMarkdown("2 * 3 * 4"), "<p>2 * 3 * 4</p>");
    // Nested emphasis in either direction, and ***both***.
    assert.equal(
        renderChatMarkdown("**bold *inner* end**"),
        "<p><strong>bold <em>inner</em> end</strong></p>"
    );
    assert.equal(
        renderChatMarkdown("*italic **bold** end*"),
        "<p><em>italic <strong>bold</strong> end</em></p>"
    );
    assert.equal(renderChatMarkdown("***both***"), "<p><em><strong>both</strong></em></p>");
    // Bold around a link, and emphasis inside link text.
    assert.equal(
        renderChatMarkdown("**[site](https://example.com)**"),
        '<p><strong><a href="https://example.com" rel="noopener noreferrer nofollow">site</a></strong></p>'
    );
    assert.equal(
        renderChatMarkdown("[**site**](https://example.com)"),
        '<p><a href="https://example.com" rel="noopener noreferrer nofollow"><strong>site</strong></a></p>'
    );
});

test("fenced code blocks: lang, escaped script inside and outside, no markdown inside", () => {
    const html = renderChatMarkdown(
        'Before <script>alert(1)</script>\n```js\nconst s = "<script>alert(2)</script>";\n**not bold**\n```'
    );
    assert.ok(html.includes("<p>Before &lt;script&gt;alert(1)&lt;/script&gt;</p>"), html);
    assert.ok(
        html.includes(
            '<pre class="ai-code" data-lang="js"><code>const s = "&lt;script&gt;alert(2)&lt;/script&gt;";\n**not bold**</code></pre>'
        ),
        html
    );
    assert.ok(!html.includes("<script>"), html);
    assert.ok(!html.includes("<strong>"), html);

    // No language -> no data-lang attribute.
    assert.equal(
        renderChatMarkdown("```\nplain\n```"),
        '<pre class="ai-code"><code>plain</code></pre>'
    );
    // Language is lowercased.
    assert.equal(
        renderChatMarkdown("```TypeScript\nx\n```"),
        '<pre class="ai-code" data-lang="typescript"><code>x</code></pre>'
    );
    // Hostile/invalid language tokens are omitted entirely (no attribute breakout).
    const evil = renderChatMarkdown('```js"onmouseover="alert(1)\nx\n```');
    assert.equal(evil, '<pre class="ai-code"><code>x</code></pre>');
    assert.ok(!evil.includes("data-lang") && !evil.includes("onmouseover"), evil);
    const invalid = renderChatMarkdown("```c++\nx\n```");
    assert.equal(invalid, '<pre class="ai-code"><code>x</code></pre>');
});

test("raw HTML injection never becomes markup", () => {
    const img = renderChatMarkdown('<img src=x onerror="alert(1)">');
    assert.equal(img, '<p>&lt;img src=x onerror="alert(1)"&gt;</p>');
    assert.ok(!img.includes("<img"));

    const anchor = renderChatMarkdown('<a href="javascript:alert(1)">click</a>');
    assert.equal(anchor, '<p>&lt;a href="javascript:alert(1)"&gt;click&lt;/a&gt;</p>');
    assert.ok(!anchor.includes("<a "));

    const script = renderChatMarkdown("<script>alert(1)</script>");
    assert.equal(script, "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
    assert.ok(!script.includes("<script>"));

    const svg = renderChatMarkdown("<svg onload=alert(1)>");
    assert.ok(!svg.includes("<svg"), svg);
});

test("link hardening: http/https/mailto only, href attribute-escaped", () => {
    assert.equal(
        renderChatMarkdown("[site](https://example.com/page?a=1&b=2)"),
        '<p><a href="https://example.com/page?a=1&amp;b=2" rel="noopener noreferrer nofollow">site</a></p>'
    );
    assert.equal(
        renderChatMarkdown("[mail](mailto:someone@example.com)"),
        '<p><a href="mailto:someone@example.com" rel="noopener noreferrer nofollow">mail</a></p>'
    );
    assert.equal(
        renderChatMarkdown("[old](http://example.com)"),
        '<p><a href="http://example.com" rel="noopener noreferrer nofollow">old</a></p>'
    );
    // Underscores in a valid URL are preserved (emphasis cannot corrupt hrefs).
    assert.equal(
        renderChatMarkdown("[x](https://example.com/a_b_c)"),
        '<p><a href="https://example.com/a_b_c" rel="noopener noreferrer nofollow">x</a></p>'
    );
    // A quote-bearing URL cannot break out of the href attribute.
    const breakout = renderChatMarkdown('[x](https://example.com/"onclick="alert(1))');
    assert.ok(
        breakout.includes('href="https://example.com/&quot;onclick=&quot;alert(1"'),
        breakout
    );
    assert.ok(!breakout.includes('"onclick="'), breakout);

    // Dangerous or unsupported schemes render as literal markdown, no anchor.
    for (const url of [
        "javascript:alert(1)",
        "JaVaScRiPt:alert(1)",
        "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
        "vbscript:msgbox(1)",
        "//evil.example/phish",
        "/relative/path",
        "ftp://example.com/file",
        "https://user:pass@example.com/"
    ]) {
        const html = renderChatMarkdown(`[click](${url})`);
        assert.ok(!html.includes("<a "), `${url} -> ${html}`);
        assert.ok(!html.includes("href="), `${url} -> ${html}`);
    }
    assert.equal(
        renderChatMarkdown("[click](javascript:alert(1))"),
        "<p>[click](javascript:alert(1))</p>"
    );
    // Images are unsupported: literal text, no <img>, no link.
    const image = renderChatMarkdown("![alt text](https://example.com/x.png)");
    assert.equal(image, "<p>![alt text](https://example.com/x.png)</p>");
    assert.ok(!image.includes("<img") && !image.includes("<a "));
});

test("headings cap at h6 (h3 minimum), lists, blockquotes, and horizontal rule", () => {
    assert.equal(
        renderChatMarkdown("# H1\n## H2\n### H3\n#### H4\n###### H6\n####### capped"),
        '<h3 class="ai-md-h">H1</h3>\n<h4 class="ai-md-h">H2</h4>\n<h5 class="ai-md-h">H3</h5>\n' +
            '<h6 class="ai-md-h">H4</h6>\n<h6 class="ai-md-h">H6</h6>\n<h6 class="ai-md-h">capped</h6>'
    );
    assert.equal(renderChatMarkdown("#NoSpace"), "<p>#NoSpace</p>");
    assert.equal(
        renderChatMarkdown("- one\n- two\n* three\n\n1. first\n2) second"),
        "<ul><li>one</li><li>two</li><li>three</li></ul>\n<ol><li>first</li><li>second</li></ol>"
    );
    assert.equal(
        renderChatMarkdown("> quoted **bold**\n> second line"),
        "<blockquote>quoted <strong>bold</strong><br>second line</blockquote>"
    );
    assert.equal(renderChatMarkdown("above\n\n---\n\nbelow"), "<p>above</p>\n<hr>\n<p>below</p>");
    // Inline formatting works inside list items and headings.
    assert.equal(
        renderChatMarkdown("## A `code` heading"),
        '<h4 class="ai-md-h">A <code class="ai-md-code">code</code> heading</h4>'
    );
});

test("unbalanced/malformed markers degrade to literal text", () => {
    assert.equal(renderChatMarkdown("**bold"), "<p>**bold</p>");
    assert.equal(renderChatMarkdown("*italic"), "<p>*italic</p>");
    assert.equal(renderChatMarkdown("_italic"), "<p>_italic</p>");
    assert.equal(renderChatMarkdown("`code"), "<p>`code</p>");
    assert.equal(renderChatMarkdown("[x](https://example.com"), "<p>[x](https://example.com</p>");
    assert.equal(renderChatMarkdown("a ** b"), "<p>a ** b</p>");
    const unclosedFence = renderChatMarkdown("```js\ncode");
    assert.equal(unclosedFence, "<p>```js<br>code</p>");
    assert.ok(!unclosedFence.includes("<pre"));
});

test("input cap truncates at MAX_MARKDOWN_INPUT_LENGTH", () => {
    assert.equal(MAX_MARKDOWN_INPUT_LENGTH, 100_000);
    const html = renderChatMarkdown("a".repeat(MAX_MARKDOWN_INPUT_LENGTH + 5000));
    assert.equal(html, `<p>${"a".repeat(MAX_MARKDOWN_INPUT_LENGTH)}</p>`);
    // Content past the cap (including a fence) is gone entirely.
    const fenced = `${"x".repeat(MAX_MARKDOWN_INPUT_LENGTH)}\n\`\`\`js\ncode\n\`\`\``;
    assert.deepEqual(extractChatCodeBlocks(fenced), []);
});

test("extractChatCodeBlocks lists closed fences from raw markdown", () => {
    const md = [
        "intro",
        "```JS",
        'const a = "<b>";',
        "**not bold**",
        "```",
        "between",
        "```",
        "plain <x>",
        "",
        "second line",
        "```",
        "```bad_lang!",
        "weird",
        "```",
        "```python",
        "unclosed"
    ].join("\n");
    assert.deepEqual(extractChatCodeBlocks(md), [
        { language: "js", code: 'const a = "<b>";\n**not bold**' },
        { language: "", code: "plain <x>\n\nsecond line" },
        { language: "", code: "weird" }
    ]);
    assert.deepEqual(extractChatCodeBlocks("```ts extra-info\nx\n```"), [
        { language: "ts", code: "x" }
    ]);
    assert.deepEqual(extractChatCodeBlocks("no fences here"), []);
    assert.deepEqual(extractChatCodeBlocks("```js\nnever closed"), []);
    for (const bad of [null, undefined, 42, {}, []]) {
        assert.deepEqual(extractChatCodeBlocks(bad), [], String(bad));
    }
});
