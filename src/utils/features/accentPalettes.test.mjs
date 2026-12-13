import assert from "node:assert/strict";
import test from "node:test";
import {
    ACCENT_PALETTES,
    DEFAULT_ACCENT_PALETTE_ID,
    accentPaletteCssVars,
    bestOnAccent,
    contrastRatio,
    getAccentPalette,
    isAccessiblePair,
} from "./accentPalettes.ts";

const HEX6 = /^#[0-9a-f]{6}$/;
const closeTo = (actual, expected, tolerance = 0.01) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ~= ${expected}`);

test("contrastRatio: WCAG known values (black/white = 21, identical = 1)", () => {
    closeTo(contrastRatio("#000000", "#ffffff"), 21);
    closeTo(contrastRatio("#ffffff", "#000000"), 21); // symmetric
    assert.equal(contrastRatio("#2f6f8e", "#2f6f8e"), 1);
    assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);
    // #767676 is the lightest gray that passes AA on white (~4.54:1).
    closeTo(contrastRatio("#767676", "#ffffff"), 4.54);
    closeTo(contrastRatio("#949494", "#ffffff"), 3.03);
    // Shorthand, optional #, case, and surrounding whitespace normalize.
    closeTo(contrastRatio("#FFF", "000"), 21);
    closeTo(contrastRatio(" #FfFfFf ", "#000"), 21);
});

test("contrastRatio: unparseable input yields 1, never NaN", () => {
    for (const bad of [null, undefined, 42, {}, [], "", "red", "#12345", "#gggggg", "#1234567"]) {
        assert.equal(contrastRatio(bad, "#ffffff"), 1, String(bad));
        assert.equal(contrastRatio("#ffffff", bad), 1, String(bad));
    }
});

test("ACCENT_PALETTES: ten curated families, unique ids, well-formed swatches", () => {
    assert.equal(ACCENT_PALETTES.length, 10);
    assert.deepEqual(
        ACCENT_PALETTES.map((palette) => palette.id),
        [
            "glacial-blue",
            "sage",
            "amber-clay",
            "rosewood",
            "violet-dusk",
            "teal-lagoon",
            "graphite",
            "sandstone",
            "coral-muted",
            "mint",
        ]
    );
    assert.equal(new Set(ACCENT_PALETTES.map((palette) => palette.id)).size, 10, "ids unique");
    for (const palette of ACCENT_PALETTES) {
        assert.equal(typeof palette.label, "string");
        assert.ok(palette.label.length > 0, palette.id);
        assert.equal(typeof palette.dark, "boolean", palette.id);
        assert.deepEqual(Object.keys(palette.swatches), ["accent", "accentHover", "accentSoft", "onAccent"]);
        for (const [name, value] of Object.entries(palette.swatches)) {
            assert.match(value, HEX6, `${palette.id}.${name}`);
        }
        assert.notEqual(palette.swatches.accent, palette.swatches.accentHover, `${palette.id} hover differs`);
        // `dark` tracks a deep accent carrying light text (and vice versa).
        assert.equal(palette.swatches.onAccent === "#ffffff", palette.dark, palette.id);
    }
    assert.equal(DEFAULT_ACCENT_PALETTE_ID, "glacial-blue");
    assert.equal(ACCENT_PALETTES[0].id, DEFAULT_ACCENT_PALETTE_ID, "default is the first entry");
    assert.ok(Object.isFrozen(ACCENT_PALETTES));
    assert.ok(ACCENT_PALETTES.every((palette) => Object.isFrozen(palette) && Object.isFrozen(palette.swatches)));
});

test("every built-in palette: onAccent meets 4.5:1 against its accent", () => {
    for (const palette of ACCENT_PALETTES) {
        const { accent, onAccent } = palette.swatches;
        const ratio = contrastRatio(onAccent, accent);
        assert.ok(ratio >= 4.5, `${palette.id}: ${onAccent} on ${accent} = ${ratio.toFixed(2)}:1`);
        assert.ok(isAccessiblePair(onAccent, accent), palette.id);
        assert.ok(isAccessiblePair(onAccent, accent, 4.5), palette.id);
    }
    // Weakest built-in pair still clears the bar honestly (~5.18:1).
    closeTo(contrastRatio("#ffffff", getAccentPalette("amber-clay").swatches.accent), 5.18);
});

test("getAccentPalette: exact, trimmed, case-insensitive lookup", () => {
    const sage = ACCENT_PALETTES.find((palette) => palette.id === "sage");
    assert.equal(getAccentPalette("sage"), sage);
    assert.equal(getAccentPalette("  Sage  "), sage);
    assert.equal(getAccentPalette("SAGE"), sage);
    assert.equal(getAccentPalette("glacial-blue"), ACCENT_PALETTES[0]);
});

test("getAccentPalette: unknown/blank/non-string ids fall back to the default", () => {
    const fallback = ACCENT_PALETTES[0];
    for (const bad of [undefined, null, "", "   ", "nope", "glacial_blue", 42, true, {}, []]) {
        assert.equal(getAccentPalette(bad), fallback, String(bad));
    }
    assert.equal(getAccentPalette().id, DEFAULT_ACCENT_PALETTE_ID);
});

test("bestOnAccent: black on light accents, white on dark ones, always AA", () => {
    assert.equal(bestOnAccent("#ffffff"), "#000000");
    assert.equal(bestOnAccent("#000000"), "#ffffff");
    assert.equal(bestOnAccent("#d9c7a5"), "#000000", "sandstone accent");
    assert.equal(bestOnAccent("#8fc7a8"), "#000000", "mint accent");
    assert.equal(bestOnAccent("#454a50"), "#ffffff", "graphite accent");
    assert.equal(bestOnAccent("#FFF"), "#000000", "shorthand input");
    // Unparseable input ties both candidates at ratio 1 -> white.
    assert.equal(bestOnAccent("bogus"), "#ffffff");
    assert.equal(bestOnAccent(null), "#ffffff");
    assert.equal(bestOnAccent(undefined), "#ffffff");
    // For any valid color, black or white (whichever wins) reaches 4.5:1.
    const probe = ["#777777", "#808080", "#949494", "#2f6f8e", "#a05c28", "#d9c7a5", "#625090", "#b5503c"];
    for (const color of probe) {
        const foreground = bestOnAccent(color);
        assert.ok(["#000000", "#ffffff"].includes(foreground), color);
        assert.ok(contrastRatio(foreground, color) >= 4.5, `${color} with ${foreground}`);
    }
    // Built-ins: bestOnAccent agrees with the curated onAccent direction.
    for (const palette of ACCENT_PALETTES) {
        const best = bestOnAccent(palette.swatches.accent);
        const curatedIsWhite = palette.swatches.onAccent === "#ffffff";
        assert.equal(best === "#ffffff", curatedIsWhite, palette.id);
    }
});

test("isAccessiblePair: default 4.5 threshold, custom thresholds, defensive inputs", () => {
    assert.equal(isAccessiblePair("#000000", "#ffffff"), true);
    assert.equal(isAccessiblePair("#ffffff", "#ffffff"), false);
    assert.equal(isAccessiblePair("#767676", "#ffffff"), true, "4.54:1 passes AA");
    assert.equal(isAccessiblePair("#949494", "#ffffff"), false, "3.03:1 fails AA default");
    assert.equal(isAccessiblePair("#949494", "#ffffff", 3), true, "passes a 3:1 threshold");
    assert.equal(isAccessiblePair("#767676", "#ffffff", 7), false, "fails AAA 7:1");
    assert.equal(isAccessiblePair("#000000", "#ffffff", 21), true);
    // Unusable thresholds fall back to 4.5.
    for (const bad of [NaN, Infinity, -Infinity, 0, 0.5, "3", null, {}]) {
        assert.equal(isAccessiblePair("#949494", "#ffffff", bad), false, String(bad));
        assert.equal(isAccessiblePair("#000000", "#ffffff", bad), true, String(bad));
    }
    assert.equal(isAccessiblePair("bogus", "#ffffff"), false);
    assert.equal(isAccessiblePair("#ffffff", null), false);
});

test("accentPaletteCssVars: exact --sf-accent* shape for a built-in palette", () => {
    const sage = getAccentPalette("sage");
    assert.deepEqual(accentPaletteCssVars(sage), {
        "--sf-accent": "#546b4c",
        "--sf-accent-hover": "#435a3e",
        "--sf-accent-soft": "#e0e7d8",
        "--sf-on-accent": "#ffffff",
    });
    assert.deepEqual(accentPaletteCssVars(getAccentPalette(DEFAULT_ACCENT_PALETTE_ID)), {
        "--sf-accent": "#2f6f8e",
        "--sf-accent-hover": "#245c76",
        "--sf-accent-soft": "#d9e9f1",
        "--sf-on-accent": "#ffffff",
    });
    for (const palette of ACCENT_PALETTES) {
        const vars = accentPaletteCssVars(palette);
        assert.deepEqual(Object.keys(vars), ["--sf-accent", "--sf-accent-hover", "--sf-accent-soft", "--sf-on-accent"]);
        for (const value of Object.values(vars)) assert.match(value, HEX6, palette.id);
        assert.equal(vars["--sf-accent"], palette.swatches.accent);
        assert.equal(vars["--sf-on-accent"], palette.swatches.onAccent);
    }
});

test("accentPaletteCssVars: bare swatches, normalization, and per-field fallbacks", () => {
    // Bare swatches object and shorthand/uppercase hex normalize.
    assert.deepEqual(
        accentPaletteCssVars({
            accent: "#ABC",
            accentHover: "112233",
            accentSoft: "#DDEEFF",
            onAccent: "#000000",
        }),
        {
            "--sf-accent": "#aabbcc",
            "--sf-accent-hover": "#112233",
            "--sf-accent-soft": "#ddeeff",
            "--sf-on-accent": "#000000",
        }
    );
    // Missing/invalid onAccent is derived from the sanitized accent.
    assert.equal(
        accentPaletteCssVars({ swatches: { accent: "#d9c7a5" } })["--sf-on-accent"],
        "#000000",
        "light accent derives dark ink"
    );
    assert.equal(
        accentPaletteCssVars({ swatches: { accent: "#454a50", onAccent: "junk" } })["--sf-on-accent"],
        "#ffffff",
        "dark accent derives white"
    );
    // Other missing fields fall back to the default palette per-field.
    const partial = accentPaletteCssVars({ swatches: { accent: "#454a50", onAccent: "#ffffff" } });
    assert.equal(partial["--sf-accent"], "#454a50");
    assert.equal(partial["--sf-accent-hover"], "#245c76");
    assert.equal(partial["--sf-accent-soft"], "#d9e9f1");
});

test("accentPaletteCssVars: bogus input yields the default palette's vars", () => {
    const expected = {
        "--sf-accent": "#2f6f8e",
        "--sf-accent-hover": "#245c76",
        "--sf-accent-soft": "#d9e9f1",
        "--sf-on-accent": "#ffffff",
    };
    for (const bad of [undefined, null, 42, "sage", {}, [], { swatches: null }, { swatches: { accent: "junk" } }]) {
        assert.deepEqual(accentPaletteCssVars(bad), expected, String(JSON.stringify(bad)));
    }
});
