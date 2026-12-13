import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_FONT_PRESET_ID,
    DEFAULT_FONT_SETTINGS,
    FONT_SIZE_SCALE_DEFAULT,
    FONT_SIZE_SCALE_MAX,
    FONT_SIZE_SCALE_MIN,
    FONT_STACK_PRESETS,
    FONT_WEIGHT_VALUES,
    LETTER_SPACING_EM_DEFAULT,
    LETTER_SPACING_EM_MAX,
    LETTER_SPACING_EM_MIN,
    LINE_HEIGHT_DEFAULT,
    LINE_HEIGHT_MAX,
    LINE_HEIGHT_MIN,
    fontCssFor,
    fontSettingsToCssVars,
    getFontStack,
    parseFontSettings,
    serializeFontSettings,
} from "./fontCustomization.ts";

const SYSTEM_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF_STACK = 'Georgia, "Iowan Old Style", "Palatino Linotype", "Book Antiqua", "Times New Roman", Times, serif';

test("FONT_STACK_PRESETS are curated plain stacks: unique ids, valid categories, no urls", () => {
    assert.deepEqual(
        FONT_STACK_PRESETS.map((preset) => preset.id),
        ["system", "grotesque", "humanist", "serif", "mono", "rounded"]
    );
    assert.equal(new Set(FONT_STACK_PRESETS.map((preset) => preset.id)).size, FONT_STACK_PRESETS.length);
    const categories = new Set(["sans", "serif", "mono", "rounded"]);
    for (const preset of FONT_STACK_PRESETS) {
        assert.ok(preset.label.length > 0, preset.id);
        assert.ok(categories.has(preset.category), `${preset.id}: ${preset.category}`);
        assert.ok(preset.familyCss.length > 0, preset.id);
        // Plain stack strings only: no downloads, imports, or terminators.
        assert.ok(!preset.familyCss.includes("url("), preset.id);
        assert.ok(!preset.familyCss.includes("@"), preset.id);
        assert.ok(!preset.familyCss.includes(";"), preset.id);
        assert.ok(!preset.familyCss.includes("{"), preset.id);
        assert.ok(!/https?:/.test(preset.familyCss), preset.id);
    }
    assert.equal(getFontStack("system").familyCss, SYSTEM_STACK);
    assert.equal(getFontStack("system").category, "sans");
    // Grotesque references Inter by name only, then ui-sans fallbacks.
    const grotesque = getFontStack("grotesque");
    assert.equal(grotesque.category, "sans");
    assert.ok(grotesque.familyCss.startsWith("Inter, ui-sans-serif, system-ui"), grotesque.familyCss);
    // Humanist leads with Segoe UI.
    assert.ok(getFontStack("humanist").familyCss.startsWith('"Segoe UI"'));
    assert.equal(getFontStack("humanist").category, "sans");
    // Serif / mono / rounded signature families.
    assert.equal(getFontStack("serif").familyCss, SERIF_STACK);
    assert.equal(getFontStack("serif").category, "serif");
    assert.ok(getFontStack("serif").familyCss.endsWith("serif"));
    const mono = getFontStack("mono");
    assert.equal(mono.category, "mono");
    assert.ok(mono.familyCss.startsWith("ui-monospace,"), mono.familyCss);
    assert.ok(mono.familyCss.endsWith("monospace"));
    const rounded = getFontStack("rounded");
    assert.equal(rounded.category, "rounded");
    assert.ok(rounded.familyCss.startsWith("ui-rounded,"), rounded.familyCss);
});

test("getFontStack falls back to the system preset for unknown/non-string ids", () => {
    for (const bad of ["nope", "", "   ", "system-ui", null, undefined, 42, true, {}, []]) {
        const preset = getFontStack(bad);
        assert.equal(preset.id, "system", String(bad));
        assert.equal(preset.familyCss, SYSTEM_STACK, String(bad));
    }
    assert.equal(DEFAULT_FONT_PRESET_ID, "system");
    // Trim/case are repaired.
    assert.equal(getFontStack(" SERIF ").id, "serif");
    assert.equal(getFontStack("Mono").id, "mono");
    assert.equal(getFontStack("ROUNDED").id, "rounded");
    // The known preset object itself is returned.
    assert.equal(getFontStack("serif"), FONT_STACK_PRESETS.find((preset) => preset.id === "serif"));
});

test("parseFontSettings yields the defaults for bogus input and accepts JSON strings", () => {
    const defaults = {
        fontPresetId: "system",
        fontSizeScale: 1,
        fontWeight: "normal",
        letterSpacingEm: 0,
        lineHeight: 1.5,
    };
    assert.deepEqual({ ...DEFAULT_FONT_SETTINGS }, defaults);
    for (const raw of [null, undefined, 42, true, "not json", "", "[]", "null", {}, [], ["x"]]) {
        assert.deepEqual(parseFontSettings(raw), defaults, String(raw));
    }
    assert.deepEqual(parseFontSettings('{"fontPresetId":"serif","fontSizeScale":1.1,"fontWeight":"semibold","letterSpacingEm":0.01,"lineHeight":1.7}'), {
        fontPresetId: "serif",
        fontSizeScale: 1.1,
        fontWeight: "semibold",
        letterSpacingEm: 0.01,
        lineHeight: 1.7,
    });
    // Each call returns a fresh copy; mutating it cannot corrupt the defaults.
    const copy = parseFontSettings(null);
    assert.notEqual(copy, DEFAULT_FONT_SETTINGS);
    copy.fontSizeScale = 99;
    assert.equal(parseFontSettings(null).fontSizeScale, FONT_SIZE_SCALE_DEFAULT);
});

test("parseFontSettings repairs invalid fields, strips unknowns, and normalizes enums", () => {
    assert.deepEqual(
        parseFontSettings({
            fontPresetId: " Comic Sans MS ",
            fontSizeScale: "1.2",
            fontWeight: "BOLD",
            letterSpacingEm: Number.NaN,
            lineHeight: Number.POSITIVE_INFINITY,
            evil: "<script>",
        }),
        { fontPresetId: "system", fontSizeScale: 1, fontWeight: "normal", letterSpacingEm: 0, lineHeight: 1.5 }
    );
    assert.deepEqual(
        parseFontSettings({ fontPresetId: " GROTESQUE ", fontWeight: " Medium " }),
        { fontPresetId: "grotesque", fontSizeScale: 1, fontWeight: "medium", letterSpacingEm: 0, lineHeight: 1.5 }
    );
    for (const bad of [400, 600, null, {}, ["semibold"]]) {
        assert.equal(parseFontSettings({ fontWeight: bad }).fontWeight, "normal", String(bad));
    }
    // Non-number numerics (even numeric strings) repair to the default.
    for (const key of ["fontSizeScale", "letterSpacingEm", "lineHeight"]) {
        assert.equal(parseFontSettings({ [key]: "1.1" })[key], parseFontSettings(null)[key], key);
        assert.equal(parseFontSettings({ [key]: null })[key], parseFontSettings(null)[key], key);
    }
});

test("parseFontSettings clamps and rounds numeric settings to their ranges", () => {
    assert.equal(FONT_SIZE_SCALE_MIN, 0.9);
    assert.equal(FONT_SIZE_SCALE_MAX, 1.15);
    assert.equal(LETTER_SPACING_EM_MIN, -0.02);
    assert.equal(LETTER_SPACING_EM_MAX, 0.05);
    assert.equal(LINE_HEIGHT_MIN, 1.3);
    assert.equal(LINE_HEIGHT_MAX, 1.8);
    assert.equal(LETTER_SPACING_EM_DEFAULT, 0);
    assert.equal(LINE_HEIGHT_DEFAULT, 1.5);

    assert.equal(parseFontSettings({ fontSizeScale: 0.5 }).fontSizeScale, 0.9);
    assert.equal(parseFontSettings({ fontSizeScale: 2 }).fontSizeScale, 1.15);
    assert.equal(parseFontSettings({ fontSizeScale: 0.9 }).fontSizeScale, 0.9);
    assert.equal(parseFontSettings({ fontSizeScale: 1.15 }).fontSizeScale, 1.15);
    assert.equal(parseFontSettings({ fontSizeScale: 1.094 }).fontSizeScale, 1.09);
    assert.equal(parseFontSettings({ fontSizeScale: 1.096 }).fontSizeScale, 1.1);

    assert.equal(parseFontSettings({ letterSpacingEm: -1 }).letterSpacingEm, -0.02);
    assert.equal(parseFontSettings({ letterSpacingEm: 1 }).letterSpacingEm, 0.05);
    assert.equal(parseFontSettings({ letterSpacingEm: 0.01234 }).letterSpacingEm, 0.012);
    assert.equal(parseFontSettings({ letterSpacingEm: -0.0176 }).letterSpacingEm, -0.018);
    // A tiny negative rounds to positive 0, not -0.
    assert.ok(Object.is(parseFontSettings({ letterSpacingEm: -0.0004 }).letterSpacingEm, 0));

    assert.equal(parseFontSettings({ lineHeight: 0 }).lineHeight, 1.3);
    assert.equal(parseFontSettings({ lineHeight: 99 }).lineHeight, 1.8);
    assert.equal(parseFontSettings({ lineHeight: 1.567 }).lineHeight, 1.57);
    assert.equal(parseFontSettings({ lineHeight: 1.3 }).lineHeight, 1.3);
});

test("font weight mapping is normal/medium/semibold -> 400/500/600", () => {
    assert.deepEqual({ ...FONT_WEIGHT_VALUES }, { normal: 400, medium: 500, semibold: 600 });
    for (const [weight, css] of [["normal", "400"], ["medium", "500"], ["semibold", "600"]]) {
        assert.equal(fontSettingsToCssVars({ fontWeight: weight })["--sf-font-heading-weight"], css, weight);
    }
    assert.equal(fontSettingsToCssVars({ fontWeight: "bogus" })["--sf-font-heading-weight"], "400");
});

test("fontSettingsToCssVars emits exact vars for defaults and custom settings (sanitized)", () => {
    assert.deepEqual(fontSettingsToCssVars(parseFontSettings(null)), {
        "--sf-font-family": SYSTEM_STACK,
        "--sf-font-heading-family": SYSTEM_STACK,
        "--sf-font-heading-weight": "400",
        "--sf-font-scale": "1",
        "--sf-letter-spacing": "0em",
        "--sf-line-height": "1.5",
    });
    assert.deepEqual(
        fontSettingsToCssVars({
            fontPresetId: "serif",
            fontSizeScale: 1.1,
            fontWeight: "semibold",
            letterSpacingEm: -0.02,
            lineHeight: 1.8,
        }),
        {
            "--sf-font-family": SERIF_STACK,
            "--sf-font-heading-family": SERIF_STACK,
            "--sf-font-heading-weight": "600",
            "--sf-font-scale": "1.1",
            "--sf-letter-spacing": "-0.02em",
            "--sf-line-height": "1.8",
        }
    );
    // Raw/bogus input is sanitized first: clamped, rounded, preset fallback.
    const vars = fontSettingsToCssVars({
        fontPresetId: "nope",
        fontSizeScale: 9,
        fontWeight: "heavy",
        letterSpacingEm: 0.0499,
        lineHeight: 1,
    });
    assert.equal(vars["--sf-font-family"], SYSTEM_STACK);
    assert.equal(vars["--sf-font-scale"], "1.15");
    assert.equal(vars["--sf-font-heading-weight"], "400");
    assert.equal(vars["--sf-letter-spacing"], "0.05em");
    assert.equal(vars["--sf-line-height"], "1.3");
    assert.equal(fontSettingsToCssVars(null)["--sf-font-family"], SYSTEM_STACK);
    assert.equal(fontSettingsToCssVars("garbage")["--sf-line-height"], "1.5");
});

test("fontCssFor returns identical body/heading font-family declarations", () => {
    assert.deepEqual(fontCssFor(parseFontSettings(null)), {
        body: `font-family: ${SYSTEM_STACK};`,
        heading: `font-family: ${SYSTEM_STACK};`,
    });
    const serif = fontCssFor({ fontPresetId: "serif", fontWeight: "semibold", fontSizeScale: 2 });
    assert.equal(serif.body, `font-family: ${SERIF_STACK};`);
    assert.equal(serif.heading, serif.body, "headings share the body stack by default");
    assert.ok(!serif.heading.includes("font-weight"), "weight rides the CSS var, not the declaration");
    // Bogus input degrades to the system stack rather than leaking raw text.
    assert.equal(fontCssFor({ fontPresetId: "x; } body { color: red" }).body, `font-family: ${SYSTEM_STACK};`);
    assert.equal(fontCssFor(undefined).heading, `font-family: ${SYSTEM_STACK};`);
    assert.equal(fontCssFor("not json").body, `font-family: ${SYSTEM_STACK};`);
});

test("serializeFontSettings/parseFontSettings roundtrip is sanitized and idempotent", () => {
    const settings = {
        fontPresetId: "mono",
        fontSizeScale: 0.95,
        fontWeight: "medium",
        letterSpacingEm: 0.02,
        lineHeight: 1.65,
    };
    const text = serializeFontSettings(settings);
    assert.equal(typeof text, "string");
    assert.deepEqual(parseFontSettings(text), settings);
    assert.equal(serializeFontSettings(parseFontSettings(text)), text, "re-serializing is stable");

    // Serializing sanitizes first, so storage never holds unsanitized data.
    assert.deepEqual(parseFontSettings(serializeFontSettings({ fontPresetId: "nope", fontSizeScale: 9, evil: 1 })), {
        fontPresetId: "system",
        fontSizeScale: 1.15,
        fontWeight: "normal",
        letterSpacingEm: 0,
        lineHeight: 1.5,
    });
    assert.equal(
        serializeFontSettings(null),
        '{"fontPresetId":"system","fontSizeScale":1,"fontWeight":"normal","letterSpacingEm":0,"lineHeight":1.5}'
    );
    assert.equal(serializeFontSettings([]), serializeFontSettings(null));
});
