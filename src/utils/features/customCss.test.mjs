import assert from "node:assert/strict";
import test from "node:test";
import {
    CUSTOM_CSS_MAX_LENGTH,
    CUSTOM_CSS_STORAGE_KEY,
    CUSTOM_CSS_STYLE_ID,
    CUSTOM_CSS_WARNING_CODES,
    parseCustomCssSetting,
    prepareCustomCssForStyleElement,
    sanitizeCustomCss,
    serializeCustomCssSetting,
    wrapScopedCss
} from "./customCss.ts";

test("constants: storage key and style id share the documented value, cap is 20000", () => {
    assert.equal(CUSTOM_CSS_STORAGE_KEY, "superfission-custom-css");
    assert.equal(CUSTOM_CSS_STYLE_ID, "superfission-custom-css");
    assert.equal(CUSTOM_CSS_MAX_LENGTH, 20000);
    assert.deepEqual(CUSTOM_CSS_WARNING_CODES, [
        "truncated",
        "control-chars-removed",
        "html-comment-removed",
        "style-breakout-removed",
        "import-removed",
        "at-rule-removed",
        "behavior-removed",
        "binding-removed",
        "expression-removed",
        "url-removed"
    ]);
});

test("normal rules pass through unchanged, with CRLF normalized and outer ws trimmed", () => {
    const css =
        "body { margin: 0; }\n.a > .b:hover { color: rgb(1, 2, 3); }\n@media (min-width: 600px) { .c { display: none; } }";
    assert.deepEqual(sanitizeCustomCss(css), { css, warnings: [] });
    // Selectors merely containing dangerous words are not declarations.
    const lookalikes = ".behavior:hover { color: red; }\n.-moz-binding { color: blue; }";
    assert.deepEqual(sanitizeCustomCss(lookalikes), { css: lookalikes, warnings: [] });

    assert.deepEqual(sanitizeCustomCss(" \r\n.a{color:red}\r\n.b{color:blue}\r"), {
        css: ".a{color:red}\n.b{color:blue}",
        warnings: []
    });
    assert.deepEqual(sanitizeCustomCss(""), { css: "", warnings: [] });
    assert.deepEqual(sanitizeCustomCss("   \n\t "), { css: "", warnings: [] });
});

test("non-string input sanitizes to empty CSS with no warnings", () => {
    for (const raw of [null, undefined, 42, true, {}, [], { css: ".a{}" }]) {
        assert.deepEqual(sanitizeCustomCss(raw), { css: "", warnings: [] }, String(raw));
    }
});

test("@import is removed in url, string, and uppercase forms; @charset too", () => {
    const result = sanitizeCustomCss(
        '@IMPORT url("https://evil.example/x.css") screen;\n@import "theme.css";\n.a{color:red}'
    );
    assert.equal(result.css, ".a{color:red}");
    assert.deepEqual(result.warnings, ["import-removed"]);

    const charset = sanitizeCustomCss('@charset "utf-8"; .a{color:red}');
    assert.equal(charset.css, ".a{color:red}");
    assert.deepEqual(charset.warnings, ["at-rule-removed"]);
});

test("javascript:, vbscript:, remote, relative, and data:text/html url() are removed", () => {
    for (const bad of [
        "url(javascript:alert(1))",
        "url( JaVaScRiPt:alert(1) )",
        'url("vbscript:msgbox(1)")',
        "url(data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)",
        "url(https://evil.example/bg.png)",
        "url(//evil.example/bg.png)",
        "url(/images/bg.png)",
        "url(images/bg.png)",
        "url()"
    ]) {
        const result = sanitizeCustomCss(`.a{background:${bad}}`);
        assert.equal(result.css, ".a{background:none}", bad);
        assert.deepEqual(result.warnings, ["url-removed"], bad);
    }
    // A bare dangerous scheme outside url() is stripped as a token.
    const bare = sanitizeCustomCss(".a{content:javascript:alert}");
    assert.equal(bare.css, ".a{content:alert}");
    assert.deepEqual(bare.warnings, ["url-removed"]);
});

test("data:image raster/SVG and fragment url() are kept verbatim", () => {
    for (const good of [
        'url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==")',
        "url(data:image/jpeg;base64,/9j/4AAQSkZJRg==)",
        "url('data:image/gif;base64,R0lGODlhAQABAAAAADs=')",
        "url(\"data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><circle r='4'/></svg>\")",
        "url(#gradient)",
        'fill:url("#mark")'
    ]) {
        const property = good.startsWith("fill") ? good : `background:${good}`;
        const css = `.a{${property}}`;
        assert.deepEqual(sanitizeCustomCss(css), { css, warnings: [] }, css);
    }
    // Literal script elements inside SVG data URIs are stripped by the
    // breakout pass, leaving an inert SVG; encoded payloads are rejected.
    const evilSvg = sanitizeCustomCss(
        '.a{background:url("data:image/svg+xml,<svg><script>alert(1)</script></svg>")}'
    );
    assert.equal(evilSvg.css, '.a{background:url("data:image/svg+xml,<svg></svg>")}');
    assert.ok(!evilSvg.css.includes("<script"));
    assert.ok(!evilSvg.css.includes("alert"));
    assert.deepEqual(evilSvg.warnings, ["style-breakout-removed"]);

    const encodedSvg = sanitizeCustomCss(
        '.a{background:url("data:image/svg+xml,%3Csvg%3E%3Cscript%3Ealert(1)%3C/script%3E%3C/svg%3E")}'
    );
    assert.equal(encodedSvg.css, ".a{background:none}");
    assert.ok(encodedSvg.warnings.includes("url-removed"));
});

test("expression() is removed including nested parens", () => {
    const result = sanitizeCustomCss(".a{width:expression(alert(1));height:EXPRESSION(eval(x))}");
    assert.equal(result.css, ".a{width:none;height:none}");
    assert.deepEqual(result.warnings, ["expression-removed"]);
    assert.ok(!result.css.includes("(") || result.css.includes("none"));
});

test("behavior: and -moz-binding declarations are removed, neighbors kept", () => {
    const result = sanitizeCustomCss(".a{behavior:url(x.htc);-moz-binding:url(x.xml#x);color:red}");
    assert.ok(!result.css.includes("behavior"), result.css);
    assert.ok(!result.css.includes("-moz-binding"), result.css);
    assert.ok(!result.css.includes("url("), result.css);
    assert.ok(result.css.includes("color:red"), result.css);
    assert.ok(result.warnings.includes("behavior-removed"));
    assert.ok(result.warnings.includes("binding-removed"));
    assert.ok(!result.warnings.includes("url-removed"), "declarations removed before url pass");
});

test("</style breakout and script elements are neutralized", () => {
    const result = sanitizeCustomCss(".a{color:red}</style><script>alert(1)</script>");
    assert.equal(result.css, ".a{color:red}");
    assert.deepEqual(result.warnings, ["style-breakout-removed"]);
    assert.ok(!result.css.toLowerCase().includes("</style"));
    assert.ok(!result.css.toLowerCase().includes("<script"));

    const spaced = sanitizeCustomCss(
        ".a{color:red}</STYLE ><ScRiPt src=x>alert(2)</sCrIpT>.b{color:blue}"
    );
    assert.ok(!spaced.css.toLowerCase().includes("</style"));
    assert.ok(!spaced.css.toLowerCase().includes("<script"));
    assert.ok(spaced.css.includes(".a{color:red}"));
    assert.ok(spaced.css.includes(".b{color:blue}"));
    assert.deepEqual(spaced.warnings, ["style-breakout-removed"]);
});

test("HTML comments are removed whole; stray tokens stripped", () => {
    const result = sanitizeCustomCss(".a{color:red} <!-- note --> .b{color:blue}");
    assert.ok(!result.css.includes("<!--"));
    assert.ok(!result.css.includes("-->"));
    assert.ok(result.css.includes(".a{color:red}"));
    assert.ok(result.css.includes(".b{color:blue}"));
    assert.deepEqual(result.warnings, ["html-comment-removed"]);

    const stray = sanitizeCustomCss(".a{color:red} -->");
    assert.equal(stray.css, ".a{color:red}");
    assert.deepEqual(stray.warnings, ["html-comment-removed"]);
});

test("control characters become spaces with a warning; tab/LF/form-feed kept", () => {
    const result = sanitizeCustomCss(".a{color:\u0001red;\tmargin:\f0}");
    assert.equal(result.css, ".a{color: red;\tmargin:\f0}");
    assert.deepEqual(result.warnings, ["control-chars-removed"]);
});

test("length cap truncates at CUSTOM_CSS_MAX_LENGTH with a warning", () => {
    const result = sanitizeCustomCss("a".repeat(CUSTOM_CSS_MAX_LENGTH + 10));
    assert.equal(result.css.length, CUSTOM_CSS_MAX_LENGTH);
    assert.deepEqual(result.warnings, ["truncated"]);

    const atCap = sanitizeCustomCss("a".repeat(CUSTOM_CSS_MAX_LENGTH));
    assert.equal(atCap.css.length, CUSTOM_CSS_MAX_LENGTH);
    assert.deepEqual(atCap.warnings, []);

    // A truncated tail is still sanitized.
    const evilTail = sanitizeCustomCss(`${"a".repeat(CUSTOM_CSS_MAX_LENGTH)}@import "x.css";`);
    assert.equal(evilTail.css.length, CUSTOM_CSS_MAX_LENGTH);
    assert.ok(!evilTail.css.includes("@import"));
});

test("warnings are deduplicated stable codes in pipeline order", () => {
    const result = sanitizeCustomCss(
        '@import "a.css";@import "b.css";.a{background:url(http://x/1.png);list-style:url(http://x/2.png)}'
    );
    assert.deepEqual(result.warnings, ["import-removed", "url-removed"]);
    assert.equal(result.css, ".a{background:none;list-style:none}");
});

test("serialize/parse round-trip is sanitized, plain-text, and idempotent", () => {
    const raw = '@import "x.css";\n.a{background:url(https://evil.example/x.png);color:red}';
    const serialized = serializeCustomCssSetting(raw);
    assert.equal(serialized, ".a{background:none;color:red}");
    assert.equal(serialized, sanitizeCustomCss(raw).css);

    // Round-trip through storage format and back.
    assert.deepEqual(parseCustomCssSetting(serialized), { css: serialized, warnings: [] });
    assert.equal(serializeCustomCssSetting(parseCustomCssSetting(raw)), serialized);
    assert.equal(serializeCustomCssSetting(serialized), serialized);
    // Serializing a sanitized result object also works.
    assert.equal(serializeCustomCssSetting(sanitizeCustomCss(raw)), serialized);

    // parse accepts wrapped records and JSON encodings of them.
    assert.equal(parseCustomCssSetting({ css: raw }).css, serialized);
    assert.equal(parseCustomCssSetting({ customCss: raw }).css, serialized);
    assert.equal(parseCustomCssSetting(JSON.stringify({ css: raw })).css, serialized);
    assert.equal(parseCustomCssSetting(JSON.stringify(serialized)).css, serialized);

    assert.equal(serializeCustomCssSetting(null), "");
    assert.deepEqual(parseCustomCssSetting(null), { css: "", warnings: [] });
    assert.deepEqual(parseCustomCssSetting(42), { css: "", warnings: [] });
    assert.deepEqual(parseCustomCssSetting({}), { css: "", warnings: [] });
});

test("wrapScopedCss returns sanitized CSS unscoped (no .sf-custom-scope prefix)", () => {
    const css = "body { margin: 0; }\n.a{background:url(javascript:alert(1))}";
    const wrapped = wrapScopedCss(css);
    assert.equal(wrapped, sanitizeCustomCss(css).css);
    assert.equal(wrapped, "body { margin: 0; }\n.a{background:none}");
    assert.ok(!wrapped.includes("sf-custom-scope"));
    assert.equal(prepareCustomCssForStyleElement(css), wrapped);
    assert.equal(wrapScopedCss(""), "");
    assert.equal(wrapScopedCss(null), "");
    assert.equal(wrapScopedCss(sanitizeCustomCss(css)), wrapped);
});
