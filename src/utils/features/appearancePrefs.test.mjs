import assert from "node:assert/strict";
import test from "node:test";
import {
    APPEARANCE_DENSITIES,
    APPEARANCE_RADII,
    APPEARANCE_TAB_STYLES,
    APPEARANCE_TOOLBAR_STYLES,
    DEFAULT_ACCENT_COLOR,
    DEFAULT_APPEARANCE_PREFS,
    MAX_BLUR_PX,
    MAX_UI_SCALE,
    MIN_BLUR_PX,
    MIN_UI_SCALE,
    appearancePrefsToCssText,
    appearancePrefsToCssVars,
    normalizeAccentColor,
    parseAppearancePrefs,
    serializeAppearancePrefs,
    updateAppearancePrefs,
} from "./appearancePrefs.ts";

const DEFAULTS = {
    accent: "#7cc4ff",
    density: "comfortable",
    radius: "soft",
    uiScale: 1,
    blur: 12,
    tabStyle: "classic",
    toolbarStyle: "docked",
    showBookmarksBar: true,
    compactNewTab: false,
};

test("defaults reproduce the current look and are frozen constants", () => {
    assert.deepEqual(DEFAULT_APPEARANCE_PREFS, DEFAULTS);
    assert.equal(DEFAULT_ACCENT_COLOR, "#7cc4ff");
    assert.ok(Object.isFrozen(DEFAULT_APPEARANCE_PREFS));
    assert.deepEqual([...APPEARANCE_DENSITIES], ["comfortable", "compact", "spacious"]);
    assert.deepEqual([...APPEARANCE_RADII], ["sharp", "soft", "round"]);
    assert.deepEqual([...APPEARANCE_TAB_STYLES], ["pill", "classic", "compact"]);
    assert.deepEqual([...APPEARANCE_TOOLBAR_STYLES], ["floating", "docked"]);
    assert.equal(MIN_UI_SCALE, 0.85);
    assert.equal(MAX_UI_SCALE, 1.25);
    assert.equal(MIN_BLUR_PX, 0);
    assert.equal(MAX_BLUR_PX, 24);
});

test("parseAppearancePrefs: bogus input yields a fresh copy of the defaults", () => {
    for (const raw of [null, undefined, 42, true, [], ["x"], "not json", "", "   ", "[]", "42", '"str"']) {
        const parsed = parseAppearancePrefs(raw);
        assert.deepEqual(parsed, DEFAULTS, String(raw));
        assert.notEqual(parsed, DEFAULT_APPEARANCE_PREFS, "never the frozen defaults object");
    }
    assert.deepEqual(parseAppearancePrefs({}), DEFAULTS);
    // Mutating a returned copy never touches the defaults.
    const copy = parseAppearancePrefs(null);
    copy.accent = "#000000";
    copy.uiScale = 9;
    assert.equal(DEFAULT_APPEARANCE_PREFS.accent, "#7cc4ff");
    assert.equal(DEFAULT_APPEARANCE_PREFS.uiScale, 1);
});

test("parseAppearancePrefs accepts JSON strings (incl. double-encoded) and objects", () => {
    const fromString = parseAppearancePrefs('{"accent":"#ABCDEF","density":"compact","uiScale":1.1}');
    assert.equal(fromString.accent, "#abcdef");
    assert.equal(fromString.density, "compact");
    assert.equal(fromString.uiScale, 1.1);
    assert.equal(fromString.radius, "soft", "missing fields fall back per-field");
    const doubleEncoded = parseAppearancePrefs(JSON.stringify(JSON.stringify({ blur: 4 })));
    assert.equal(doubleEncoded.blur, 4);
    assert.deepEqual(parseAppearancePrefs('{"accent":"#abc"}').accent, "#aabbcc");
});

test("accent: #rgb/#rrggbb only, normalized to lowercase #rrggbb; everything else repairs", () => {
    assert.equal(normalizeAccentColor("#ABC"), "#aabbcc");
    assert.equal(normalizeAccentColor("#AaBbCc"), "#aabbcc");
    assert.equal(normalizeAccentColor("  #7CC4FF  "), "#7cc4ff");
    assert.equal(normalizeAccentColor("#000"), "#000000");
    for (const bad of [
        "red",
        "transparent",
        "rgb(1,2,3)",
        "hsl(120,50%,50%)",
        "url(x)",
        "url(#foo)",
        "#abcd",
        "#aabbccdd",
        "aabbcc",
        "#ggg",
        "#12345",
        "#1234567",
        "#",
        "",
        "   ",
        "#abc;",
        "#abc } body {",
        42,
        null,
        undefined,
        true,
        {},
        ["#abc"],
    ]) {
        assert.equal(normalizeAccentColor(bad), null, String(bad));
        assert.equal(parseAppearancePrefs({ accent: bad }).accent, "#7cc4ff", String(bad));
    }
    assert.equal(parseAppearancePrefs({ accent: "#112233" }).accent, "#112233");
    assert.equal(parseAppearancePrefs({ accent: "#ABC" }).accent, "#aabbcc");
});

test("numbers: finite numbers clamp/round; non-numbers (incl. numeric strings) default", () => {
    assert.equal(parseAppearancePrefs({ uiScale: 2 }).uiScale, 1.25);
    assert.equal(parseAppearancePrefs({ uiScale: 0.5 }).uiScale, 0.85);
    assert.equal(parseAppearancePrefs({ uiScale: 0.85 }).uiScale, 0.85);
    assert.equal(parseAppearancePrefs({ uiScale: 1.25 }).uiScale, 1.25);
    assert.equal(parseAppearancePrefs({ uiScale: 1.126 }).uiScale, 1.13, "rounds to 2dp");
    assert.equal(parseAppearancePrefs({ uiScale: 1.124 }).uiScale, 1.12);
    for (const bad of ["0.9", "1.1", NaN, Infinity, -Infinity, null, true, {}]) {
        assert.equal(parseAppearancePrefs({ uiScale: bad }).uiScale, 1, String(bad));
    }
    assert.equal(parseAppearancePrefs({ blur: -5 }).blur, 0);
    assert.equal(parseAppearancePrefs({ blur: 99 }).blur, 24);
    assert.equal(parseAppearancePrefs({ blur: 0 }).blur, 0);
    assert.equal(parseAppearancePrefs({ blur: 24 }).blur, 24);
    assert.equal(parseAppearancePrefs({ blur: 12.6 }).blur, 13, "rounds to nearest px");
    assert.equal(parseAppearancePrefs({ blur: 12.4 }).blur, 12);
    for (const bad of ["8", NaN, Infinity, null, false, []]) {
        assert.equal(parseAppearancePrefs({ blur: bad }).blur, 12, String(bad));
    }
});

test("enums: unknown values repair to the field default; valid values are case-insensitive", () => {
    assert.equal(parseAppearancePrefs({ density: "cozy" }).density, "comfortable");
    assert.equal(parseAppearancePrefs({ radius: "roundish" }).radius, "soft");
    assert.equal(parseAppearancePrefs({ tabStyle: "tabs" }).tabStyle, "classic");
    assert.equal(parseAppearancePrefs({ toolbarStyle: "side" }).toolbarStyle, "docked");
    assert.equal(parseAppearancePrefs({ density: 42 }).density, "comfortable");
    assert.equal(parseAppearancePrefs({ radius: null }).radius, "soft");
    assert.equal(parseAppearancePrefs({ tabStyle: undefined }).tabStyle, "classic");
    for (const density of APPEARANCE_DENSITIES) {
        assert.equal(parseAppearancePrefs({ density }).density, density);
    }
    for (const radius of APPEARANCE_RADII) {
        assert.equal(parseAppearancePrefs({ radius }).radius, radius);
    }
    for (const tabStyle of APPEARANCE_TAB_STYLES) {
        assert.equal(parseAppearancePrefs({ tabStyle }).tabStyle, tabStyle);
    }
    for (const toolbarStyle of APPEARANCE_TOOLBAR_STYLES) {
        assert.equal(parseAppearancePrefs({ toolbarStyle }).toolbarStyle, toolbarStyle);
    }
    assert.equal(parseAppearancePrefs({ density: "COMPACT" }).density, "compact");
    assert.equal(parseAppearancePrefs({ density: " Spacious " }).density, "spacious");
    assert.equal(parseAppearancePrefs({ radius: "ROUND" }).radius, "round");
    assert.equal(parseAppearancePrefs({ tabStyle: "Pill" }).tabStyle, "pill");
    assert.equal(parseAppearancePrefs({ toolbarStyle: " Floating " }).toolbarStyle, "floating");
});

test("booleans are strict: only literal true/false count, everything else takes the field default", () => {
    assert.equal(parseAppearancePrefs({ showBookmarksBar: false }).showBookmarksBar, false);
    assert.equal(parseAppearancePrefs({ showBookmarksBar: true }).showBookmarksBar, true);
    assert.equal(parseAppearancePrefs({ compactNewTab: true }).compactNewTab, true);
    assert.equal(parseAppearancePrefs({ compactNewTab: false }).compactNewTab, false);
    // Defaults differ per flag, so coercion bugs are visible.
    for (const junk of ["false", "true", 0, 1, null, undefined, {}, []]) {
        assert.equal(parseAppearancePrefs({ showBookmarksBar: junk }).showBookmarksBar, true, String(junk));
        assert.equal(parseAppearancePrefs({ compactNewTab: junk }).compactNewTab, false, String(junk));
    }
});

test("parse strips unknown fields and repairs each field independently", () => {
    const parsed = parseAppearancePrefs({
        accent: "#112233",
        density: "compact",
        uiScale: 9,
        blur: "nope",
        radius: "bogus",
        evil: "<script>",
        extra: { nested: true },
    });
    assert.deepEqual(parsed, {
        accent: "#112233",
        density: "compact",
        radius: "soft",
        uiScale: 1.25,
        blur: 12,
        tabStyle: "classic",
        toolbarStyle: "docked",
        showBookmarksBar: true,
        compactNewTab: false,
    });
    assert.equal(Object.keys(parsed).length, 9);
    assert.equal("evil" in parsed, false);
});

test("updateAppearancePrefs: immutable, clamps, ignores unknown/invalid patch fields (keeps base)", () => {
    const base = parseAppearancePrefs({
        accent: "#112233",
        density: "compact",
        uiScale: 1.1,
        blur: 8,
        showBookmarksBar: false,
    });

    const next = updateAppearancePrefs(base, { density: "spacious", blur: 99, uiScale: 0.1 });
    assert.equal(next.density, "spacious");
    assert.equal(next.blur, 24, "out-of-range numbers clamp, they do not keep the base");
    assert.equal(next.uiScale, 0.85);
    assert.equal(next.accent, "#112233", "absent fields keep the base value");
    assert.notEqual(next, base);
    assert.deepEqual(
        base,
        { ...DEFAULTS, accent: "#112233", density: "compact", uiScale: 1.1, blur: 8, showBookmarksBar: false },
        "input is not mutated"
    );

    // Present-but-invalid fields keep the base (half-typed accent etc.).
    const invalid = updateAppearancePrefs(base, {
        accent: "red",
        density: "nope",
        radius: 42,
        uiScale: "0.9",
        blur: NaN,
        tabStyle: "tabs",
        toolbarStyle: null,
        showBookmarksBar: 1,
        compactNewTab: "true",
    });
    assert.deepEqual(invalid, base);
    assert.notEqual(invalid, base, "always returns a new object");

    // Empty / bogus patch and unknown keys: sanitized copy of the base.
    assert.deepEqual(updateAppearancePrefs(base, {}), base);
    assert.notEqual(updateAppearancePrefs(base, {}), base);
    assert.deepEqual(updateAppearancePrefs(base, null), base);
    assert.deepEqual(updateAppearancePrefs(base, { evil: 1 }), base);
    assert.equal("evil" in updateAppearancePrefs(base, { evil: 1 }), false);

    // Accent patches normalize like parse.
    assert.equal(updateAppearancePrefs(base, { accent: "#ABC" }).accent, "#aabbcc");

    // Bogus base is repaired first, then patched.
    assert.deepEqual(updateAppearancePrefs(null, { density: "compact" }), {
        ...DEFAULTS,
        density: "compact",
    });
    assert.deepEqual(updateAppearancePrefs({ uiScale: 9 }, {}), { ...DEFAULTS, uiScale: 1.25 });
});

test("serialize/parse round-trip is sanitized and idempotent", () => {
    const clean = parseAppearancePrefs({
        accent: "#ABCDEF",
        density: "compact",
        radius: "round",
        uiScale: 1.1,
        blur: 4,
        tabStyle: "pill",
        toolbarStyle: "floating",
        showBookmarksBar: false,
        compactNewTab: true,
    });
    const text = serializeAppearancePrefs(clean);
    assert.equal(typeof text, "string");
    assert.deepEqual(parseAppearancePrefs(text), clean);
    assert.equal(serializeAppearancePrefs(parseAppearancePrefs(text)), text, "stable key order");
    assert.equal(serializeAppearancePrefs(DEFAULT_APPEARANCE_PREFS), JSON.stringify(DEFAULTS));

    // Serializing sanitizes first, so storage never holds unsanitized data.
    assert.deepEqual(parseAppearancePrefs(serializeAppearancePrefs({ accent: "red", uiScale: 9, evil: 1 })), {
        ...DEFAULTS,
        uiScale: 1.25,
    });
    assert.deepEqual(parseAppearancePrefs(serializeAppearancePrefs(null)), DEFAULTS);
});

test("css vars for the defaults match the current look", () => {
    const vars = appearancePrefsToCssVars(DEFAULT_APPEARANCE_PREFS);
    assert.equal(vars["--sf-accent"], "#7cc4ff");
    assert.equal(vars["--sf-accent-soft"], "color-mix(in srgb, var(--sf-accent) 14%, transparent)");
    assert.equal(vars["--sf-accent-ring"], "color-mix(in srgb, var(--sf-accent) 55%, transparent)");
    assert.equal(vars["--sf-density"], "comfortable");
    assert.equal(vars["--sf-density-pad"], "10px");
    assert.equal(vars["--sf-density-gap"], "10px");
    assert.equal(vars["--sf-density-control-height"], "40px");
    assert.equal(vars["--sf-density-row-height"], "36px");
    assert.equal(vars["--sf-radius-scale"], "soft");
    assert.equal(vars["--sf-radius"], "12px");
    assert.equal(vars["--sf-radius-card"], "18px", "existing --sf-radius-card token (1.125rem)");
    assert.equal(vars["--sf-radius-control"], "12px", "existing --sf-radius-control token (0.75rem)");
    assert.equal(vars["--sf-ui-scale"], "1");
    assert.equal(vars["--sf-font-scale"], "1");
    assert.equal(vars["--sf-font-size"], "16px");
    assert.equal(vars["--sf-blur"], "12px");
    assert.equal(vars["--sf-blur-filter"], "blur(12px)");
    assert.equal(vars["--sf-tab-style"], "classic");
    assert.equal(vars["--sf-tab-radius"], "10px 10px 0 0");
    assert.equal(vars["--sf-tab-height"], "36px");
    assert.equal(vars["--sf-tab-pad-inline"], "10px");
    assert.equal(vars["--sf-toolbar-style"], "docked");
    assert.equal(vars["--sf-toolbar-margin"], "0px");
    assert.equal(vars["--sf-toolbar-radius"], "0px");
    assert.equal(vars["--sf-toolbar-shadow"], "none");
    assert.equal(vars["--sf-show-bookmarks-bar"], "1");
    assert.equal(vars["--sf-compact-new-tab"], "0");
    assert.ok(Object.keys(vars).every((key) => key.startsWith("--sf-")));
    assert.ok(Object.values(vars).every((value) => typeof value === "string"));
});

test("css vars: every density maps to its pad/gap/control/row tokens", () => {
    const expected = {
        compact: { pad: "6px", gap: "6px", control: "32px", row: "28px" },
        comfortable: { pad: "10px", gap: "10px", control: "40px", row: "36px" },
        spacious: { pad: "16px", gap: "16px", control: "48px", row: "44px" },
    };
    for (const [density, tokens] of Object.entries(expected)) {
        const vars = appearancePrefsToCssVars({ ...DEFAULTS, density });
        assert.equal(vars["--sf-density"], density);
        assert.equal(vars["--sf-density-pad"], tokens.pad, density);
        assert.equal(vars["--sf-density-gap"], tokens.gap, density);
        assert.equal(vars["--sf-density-control-height"], tokens.control, density);
        assert.equal(vars["--sf-density-row-height"], tokens.row, density);
    }
});

test("css vars: every radius scale maps to base/card/control px", () => {
    const expected = {
        sharp: { radius: "4px", card: "6px", control: "2px" },
        soft: { radius: "12px", card: "18px", control: "12px" },
        round: { radius: "20px", card: "28px", control: "16px" },
    };
    for (const [radius, tokens] of Object.entries(expected)) {
        const vars = appearancePrefsToCssVars({ ...DEFAULTS, radius });
        assert.equal(vars["--sf-radius-scale"], radius);
        assert.equal(vars["--sf-radius"], tokens.radius, radius);
        assert.equal(vars["--sf-radius-card"], tokens.card, radius);
        assert.equal(vars["--sf-radius-control"], tokens.control, radius);
    }
});

test("css vars: every tab style maps to radius/height/pad-inline", () => {
    const expected = {
        pill: { radius: "999px", height: "36px", pad: "14px" },
        classic: { radius: "10px 10px 0 0", height: "36px", pad: "10px" },
        compact: { radius: "6px", height: "28px", pad: "8px" },
    };
    for (const [tabStyle, tokens] of Object.entries(expected)) {
        const vars = appearancePrefsToCssVars({ ...DEFAULTS, tabStyle });
        assert.equal(vars["--sf-tab-style"], tabStyle);
        assert.equal(vars["--sf-tab-radius"], tokens.radius, tabStyle);
        assert.equal(vars["--sf-tab-height"], tokens.height, tabStyle);
        assert.equal(vars["--sf-tab-pad-inline"], tokens.pad, tabStyle);
    }
});

test("css vars: toolbar floating follows the card radius; docked stays flush", () => {
    const floatingSoft = appearancePrefsToCssVars({ ...DEFAULTS, toolbarStyle: "floating" });
    assert.equal(floatingSoft["--sf-toolbar-style"], "floating");
    assert.equal(floatingSoft["--sf-toolbar-margin"], "12px");
    assert.equal(floatingSoft["--sf-toolbar-radius"], "18px");
    assert.equal(floatingSoft["--sf-toolbar-shadow"], "0 12px 32px rgb(0 0 0 / 0.28)");

    const floatingSharp = appearancePrefsToCssVars({
        ...DEFAULTS,
        toolbarStyle: "floating",
        radius: "sharp",
    });
    assert.equal(floatingSharp["--sf-toolbar-radius"], "6px", "floating radius tracks the radius scale");

    const dockedRound = appearancePrefsToCssVars({
        ...DEFAULTS,
        toolbarStyle: "docked",
        radius: "round",
    });
    assert.equal(dockedRound["--sf-toolbar-margin"], "0px");
    assert.equal(dockedRound["--sf-toolbar-radius"], "0px", "docked is flush even at round radii");
    assert.equal(dockedRound["--sf-toolbar-shadow"], "none");
});

test("css vars: scale, blur, accent, and flag variables; bogus prefs sanitize first", () => {
    const scaled = appearancePrefsToCssVars({
        ...DEFAULTS,
        accent: "#ABC",
        uiScale: 1.25,
        blur: 0,
        showBookmarksBar: false,
        compactNewTab: true,
    });
    assert.equal(scaled["--sf-accent"], "#aabbcc");
    assert.equal(scaled["--sf-ui-scale"], "1.25");
    assert.equal(scaled["--sf-font-scale"], "1.25");
    assert.equal(scaled["--sf-font-size"], "20px");
    assert.equal(scaled["--sf-blur"], "0px");
    assert.equal(scaled["--sf-blur-filter"], "blur(0px)");
    assert.equal(scaled["--sf-show-bookmarks-bar"], "0");
    assert.equal(scaled["--sf-compact-new-tab"], "1");

    assert.equal(appearancePrefsToCssVars({ ...DEFAULTS, uiScale: 0.85 })["--sf-font-size"], "13.6px");
    assert.equal(appearancePrefsToCssVars({ ...DEFAULTS, uiScale: 1.1 })["--sf-ui-scale"], "1.1");
    assert.equal(appearancePrefsToCssVars({ ...DEFAULTS, blur: 24 })["--sf-blur-filter"], "blur(24px)");

    // Runtime-bogus inputs repair exactly like parseAppearancePrefs.
    assert.equal(appearancePrefsToCssVars({ uiScale: 99 })["--sf-ui-scale"], "1.25");
    assert.equal(appearancePrefsToCssVars({ accent: "red" })["--sf-accent"], "#7cc4ff");
    assert.deepEqual(appearancePrefsToCssVars(null), appearancePrefsToCssVars(DEFAULT_APPEARANCE_PREFS));
});

test("css text: deterministic :root block with one declaration per variable", () => {
    const text = appearancePrefsToCssText(DEFAULT_APPEARANCE_PREFS);
    const vars = appearancePrefsToCssVars(DEFAULT_APPEARANCE_PREFS);
    assert.ok(text.startsWith(":root {\n"));
    assert.ok(text.endsWith("\n}"));
    assert.ok(text.includes("  --sf-accent: #7cc4ff;"));
    assert.ok(text.includes("  --sf-radius-card: 18px;"));
    assert.ok(text.includes("  --sf-blur-filter: blur(12px);"));
    assert.equal(text.split("\n").length, Object.keys(vars).length + 2);
    assert.equal(appearancePrefsToCssText(DEFAULT_APPEARANCE_PREFS), text, "deterministic");
    assert.equal(
        appearancePrefsToCssText({ ...DEFAULTS, accent: "#ABCDEF" }),
        appearancePrefsToCssText(parseAppearancePrefs({ accent: "#abcdef" })),
        'equal post-sanitization prefs give equal text ("#ABCDEF" normalizes)'
    );
    const compact = appearancePrefsToCssText({ ...DEFAULTS, density: "compact", accent: "#ABCDEF" });
    assert.ok(compact.includes("  --sf-density-pad: 6px;"));
    assert.ok(compact.includes("  --sf-accent: #abcdef;"));
});
