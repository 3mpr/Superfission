import assert from "node:assert/strict";
import test from "node:test";
import {
    ANIMATED_BACKGROUND_KINDS,
    ANIMATED_BACKGROUND_PRESETS,
    DEFAULT_ANIMATED_BACKGROUND_SETTINGS,
    DEFAULT_DIM,
    DEFAULT_EMBER_COUNT,
    DEFAULT_OPACITY,
    DEFAULT_SEED,
    DEFAULT_SPEED,
    DEFAULT_STAR_COUNT,
    MAX_BACKGROUND_FIELD_DOTS,
    MAX_SPEED,
    buildAnimatedBackgroundCss,
    buildStaticAnimatedBackgroundCss,
    createAnimatedBackgroundSettings,
    createSeededRandom,
    generateAnimatedBackgroundField,
    generateEmberField,
    generateStarField,
    getAnimatedBackgroundPreset,
    isAnimatedBackgroundKind,
    parseAnimatedBackgroundSettings,
    sanitizeAnimatedBackgroundColor,
    sanitizeAnimatedBackgroundId,
    sanitizeAnimatedBackgroundSettings,
    sanitizeDim,
    sanitizeOpacity,
    sanitizeSeed,
    sanitizeSpeed,
    serializeAnimatedBackgroundSettings,
    updateAnimatedBackgroundSettings
} from "./animatedBackground.ts";

const DEFAULTS = {
    id: "default",
    kind: "none",
    speed: 1,
    opacity: 0.85,
    dim: 0.15,
    seed: DEFAULT_SEED,
    forceStatic: false,
    colorA: null,
    colorB: null
};

test("presets list every kind once, id mirrors kind, basics are not animated", () => {
    assert.deepEqual(
        ANIMATED_BACKGROUND_PRESETS.map((preset) => preset.id),
        ["none", "static-gradient", "aurora", "stars", "mesh", "grid-drift", "embers"]
    );
    assert.deepEqual(
        [...ANIMATED_BACKGROUND_KINDS],
        ANIMATED_BACKGROUND_PRESETS.map((p) => p.id)
    );
    for (const preset of ANIMATED_BACKGROUND_PRESETS) {
        assert.equal(preset.id, preset.kind);
        assert.equal(typeof preset.label, "string");
        assert.ok(preset.label.length > 0);
        assert.equal(typeof preset.description, "string");
        assert.ok(preset.description.length > 0);
        assert.equal(preset.animated, preset.id !== "none" && preset.id !== "static-gradient");
    }
    assert.equal(getAnimatedBackgroundPreset("aurora").label, "Aurora");
    assert.equal(getAnimatedBackgroundPreset("bogus").id, "none", "unknown repairs to none preset");
    assert.equal(getAnimatedBackgroundPreset(null).id, "none");
    assert.equal(isAnimatedBackgroundKind("grid-drift"), true);
    assert.equal(isAnimatedBackgroundKind("AURORA"), false, "exact check, no case repair");
    assert.equal(isAnimatedBackgroundKind(42), false);
});

test("parse repairs bogus input to defaults and never mutates its input", () => {
    for (const raw of [null, undefined, 42, true, [], "not json", "", "{}", {}]) {
        assert.deepEqual(parseAnimatedBackgroundSettings(raw), DEFAULTS, String(raw));
    }
    assert.deepEqual(DEFAULT_ANIMATED_BACKGROUND_SETTINGS, DEFAULTS);
    const input = { kind: "aurora", speed: 5, evil: "<script>" };
    const parsed = parseAnimatedBackgroundSettings(input);
    assert.deepEqual(input, { kind: "aurora", speed: 5, evil: "<script>" }, "input untouched");
    assert.equal(parsed.kind, "aurora");
    assert.deepEqual(
        Object.keys(parsed).sort(),
        ["colorA", "colorB", "dim", "forceStatic", "id", "kind", "opacity", "seed", "speed"],
        "unknown fields stripped"
    );
});

test("parse accepts JSON strings, wrapped objects, and bare kind shorthand", () => {
    const fromJson = parseAnimatedBackgroundSettings('{"kind":"mesh","speed":2,"opacity":0.5}');
    assert.equal(fromJson.kind, "mesh");
    assert.equal(fromJson.speed, 2);
    assert.equal(fromJson.opacity, 0.5);
    assert.equal(parseAnimatedBackgroundSettings({ settings: { kind: "embers" } }).kind, "embers");
    assert.equal(
        parseAnimatedBackgroundSettings({ animatedBackground: { kind: "stars" } }).kind,
        "stars"
    );
    assert.equal(
        parseAnimatedBackgroundSettings({ background: { kind: "aurora" } }).kind,
        "aurora"
    );
    const shorthand = parseAnimatedBackgroundSettings("GRID-DRIFT");
    assert.equal(shorthand.kind, "grid-drift", "bare kind string is case-repaired");
    assert.equal(shorthand.id, "grid-drift");
    assert.equal(
        parseAnimatedBackgroundSettings('"aurora"').kind,
        "aurora",
        "JSON string shorthand"
    );
});

test("parse validates id and kind, inferring kind from a preset id when kind is missing", () => {
    assert.equal(
        parseAnimatedBackgroundSettings({ id: "  my-profile ", kind: "aurora" }).id,
        "my-profile"
    );
    assert.equal(
        parseAnimatedBackgroundSettings({ id: "has space", kind: "aurora" }).id,
        "default"
    );
    assert.equal(
        parseAnimatedBackgroundSettings({ id: "x".repeat(65), kind: "aurora" }).id,
        "default"
    );
    assert.equal(parseAnimatedBackgroundSettings({ id: 42, kind: "aurora" }).id, "default");
    assert.equal(
        parseAnimatedBackgroundSettings({ kind: "neon-rain" }).kind,
        "none",
        "unknown kind -> safe default"
    );
    assert.equal(parseAnimatedBackgroundSettings({ kind: 42 }).kind, "none");
    assert.equal(
        parseAnimatedBackgroundSettings({ kind: "  AURORA " }).kind,
        "aurora",
        "kind case/space repaired"
    );
    const inferred = parseAnimatedBackgroundSettings({ id: "embers", speed: 1.5 });
    assert.equal(inferred.kind, "embers", "missing kind inferred from preset id");
    assert.equal(inferred.id, "embers");
    const explicitWins = parseAnimatedBackgroundSettings({ id: "embers", kind: "mesh" });
    assert.equal(explicitWins.kind, "mesh", "explicit kind beats inference");
    assert.equal(sanitizeAnimatedBackgroundId(" ok "), "ok");
    assert.equal(sanitizeAnimatedBackgroundId("no nope"), null);
    assert.equal(sanitizeAnimatedBackgroundId(""), null);
});

test("speed and opacity clamp to documented ranges; invalid numbers fall back", () => {
    assert.equal(parseAnimatedBackgroundSettings({ speed: -5 }).speed, 0);
    assert.equal(parseAnimatedBackgroundSettings({ speed: 99 }).speed, MAX_SPEED);
    assert.equal(parseAnimatedBackgroundSettings({ speed: 0 }).speed, 0);
    assert.equal(
        parseAnimatedBackgroundSettings({ speed: 1.23456 }).speed,
        1.2346,
        "quantized to 4dp"
    );
    for (const bad of ["fast", NaN, Infinity, null, true]) {
        assert.equal(
            parseAnimatedBackgroundSettings({ speed: bad }).speed,
            DEFAULT_SPEED,
            String(bad)
        );
        assert.equal(sanitizeSpeed(bad), DEFAULT_SPEED);
    }
    assert.equal(parseAnimatedBackgroundSettings({ opacity: -1 }).opacity, 0);
    assert.equal(parseAnimatedBackgroundSettings({ opacity: 2 }).opacity, 1);
    assert.equal(parseAnimatedBackgroundSettings({ opacity: 0.25 }).opacity, 0.25);
    for (const bad of ["dim", NaN, Infinity, undefined]) {
        assert.equal(
            parseAnimatedBackgroundSettings({ opacity: bad }).opacity,
            DEFAULT_OPACITY,
            String(bad)
        );
        assert.equal(sanitizeOpacity(bad), DEFAULT_OPACITY);
    }
});

test("dim converts to opacity when opacity is absent, stays in sync, and loses to opacity", () => {
    const fromDim = parseAnimatedBackgroundSettings({ dim: 0.25 });
    assert.equal(fromDim.opacity, 0.75);
    assert.equal(fromDim.dim, 0.25);
    assert.equal(parseAnimatedBackgroundSettings({ dim: 99 }).opacity, 0, "dim clamps to 1");
    assert.equal(parseAnimatedBackgroundSettings({ dim: -1 }).opacity, 1, "dim clamps to 0");
    const both = parseAnimatedBackgroundSettings({ opacity: 0.4, dim: 0.9 });
    assert.equal(both.opacity, 0.4, "opacity wins when both present");
    assert.equal(both.dim, 0.6, "dim re-derived as 1 - opacity");
    assert.equal(sanitizeDim(99), 1);
    assert.equal(sanitizeDim("x"), DEFAULT_DIM);
});

test("seed wraps into unsigned 32-bit range and repairs invalid input", () => {
    assert.equal(parseAnimatedBackgroundSettings({ seed: 7.9 }).seed, 7, "floored");
    assert.equal(parseAnimatedBackgroundSettings({ seed: -1 }).seed, 4294967295);
    assert.equal(sanitizeSeed(4294967296 + 5), 5);
    assert.equal(sanitizeSeed(0), 0);
    for (const bad of ["7", NaN, Infinity, null, undefined]) {
        assert.equal(sanitizeSeed(bad), DEFAULT_SEED, String(bad));
    }
    assert.equal(
        parseAnimatedBackgroundSettings({ forceStatic: "true" }).forceStatic,
        false,
        "only literal true enables forceStatic"
    );
    assert.equal(parseAnimatedBackgroundSettings({ forceStatic: 1 }).forceStatic, false);
    assert.equal(parseAnimatedBackgroundSettings({ forceStatic: true }).forceStatic, true);
});

test("colors pass an allowlist: hex/keywords/functions/var accepted, CSS injection rejected", () => {
    assert.equal(sanitizeAnimatedBackgroundColor("#A1B2C3"), "#a1b2c3");
    assert.equal(sanitizeAnimatedBackgroundColor("#abc"), "#abc");
    assert.equal(sanitizeAnimatedBackgroundColor("RebeccaPurple"), "rebeccapurple");
    assert.equal(sanitizeAnimatedBackgroundColor("rgb(10, 20, 30)"), "rgb(10, 20, 30)");
    assert.equal(
        sanitizeAnimatedBackgroundColor("hsla(210, 30%, 20%, 0.5)"),
        "hsla(210, 30%, 20%, 0.5)"
    );
    assert.equal(sanitizeAnimatedBackgroundColor("var(--sf-bg-a)"), "var(--sf-bg-a)");
    for (const bad of [
        "red; } body { display: none; }",
        "url(javascript:alert(1))",
        "expression(alert(1))",
        'x" onmouseover="alert(1)',
        "#12",
        "#1234567",
        "rgb(1,2,3);background:url(x)",
        "a".repeat(65),
        "",
        42,
        null
    ]) {
        assert.equal(sanitizeAnimatedBackgroundColor(bad), null, String(bad));
    }
    const parsed = parseAnimatedBackgroundSettings({ colorA: "#112233", colorB: "bogus;{}" });
    assert.equal(parsed.colorA, "#112233");
    assert.equal(parsed.colorB, null);
    const nested = parseAnimatedBackgroundSettings({ colors: { a: "#445566" } });
    assert.equal(nested.colorA, "#445566", "nested colors alias is canonicalized");
});

test("serialize/parse round-trip is sanitized and stable; create mirrors parse", () => {
    const settings = parseAnimatedBackgroundSettings({
        id: "home",
        kind: "aurora",
        speed: 1.5,
        opacity: 0.4,
        seed: 99,
        forceStatic: false,
        colorA: "#102030",
        evil: true
    });
    const text = serializeAnimatedBackgroundSettings(settings);
    assert.equal(typeof text, "string");
    assert.deepEqual(parseAnimatedBackgroundSettings(text), settings);
    assert.equal(serializeAnimatedBackgroundSettings(parseAnimatedBackgroundSettings(text)), text);
    // Serializing sanitizes first, so storage never holds junk.
    assert.deepEqual(
        parseAnimatedBackgroundSettings(
            serializeAnimatedBackgroundSettings({ kind: "nope", speed: 99, nope: 1 })
        ),
        {
            ...DEFAULTS,
            speed: 2
        }
    );
    assert.deepEqual(createAnimatedBackgroundSettings({ kind: "mesh" }).kind, "mesh");
    assert.deepEqual(createAnimatedBackgroundSettings(), DEFAULTS);
    assert.deepEqual(sanitizeAnimatedBackgroundSettings({ kind: "stars" }).kind, "stars");
});

test("update patches known fields only, converts dim-only patches, never mutates", () => {
    const base = parseAnimatedBackgroundSettings({
        id: "home",
        kind: "mesh",
        speed: 1,
        opacity: 0.8
    });
    const faster = updateAnimatedBackgroundSettings(base, { speed: 2, evil: "x" });
    assert.equal(faster.speed, 2);
    assert.equal(faster.kind, "mesh");
    assert.equal(base.speed, 1, "input untouched");
    assert.equal("evil" in faster, false);

    const dimmed = updateAnimatedBackgroundSettings(base, { dim: 0.5 });
    assert.equal(dimmed.opacity, 0.5, "dim-only patch overrides existing opacity");
    assert.equal(dimmed.dim, 0.5);
    const opaced = updateAnimatedBackgroundSettings(base, { opacity: 0.3, dim: 0.9 });
    assert.equal(opaced.opacity, 0.3, "opacity patch beats dim patch");

    const picked = updateAnimatedBackgroundSettings(base, { id: "embers" });
    assert.equal(picked.kind, "embers", "picker patch by id selects the preset");
    assert.equal(updateAnimatedBackgroundSettings(base, { kind: "bogus" }).kind, "none");
    assert.deepEqual(updateAnimatedBackgroundSettings(base, null), base);
    assert.deepEqual(updateAnimatedBackgroundSettings(base, {}), base);
});

test("seeded random and field generation are deterministic and bounded", () => {
    const a = createSeededRandom(42);
    const b = createSeededRandom(42);
    const seqA = [a(), a(), a()];
    assert.deepEqual(seqA, [b(), b(), b()]);
    assert.ok(seqA.every((v) => v >= 0 && v < 1));
    assert.notDeepEqual(
        seqA,
        (() => {
            const r = createSeededRandom(43);
            return [r(), r(), r()];
        })()
    );
    const s1 = createSeededRandom("home");
    const s2 = createSeededRandom("home");
    assert.equal(s1(), s2(), "string seeds hash deterministically");
    const def1 = createSeededRandom();
    const def2 = createSeededRandom(DEFAULT_SEED);
    assert.equal(def1(), def2(), "undefined seed uses DEFAULT_SEED");
    const bad1 = createSeededRandom(NaN);
    const bad2 = createSeededRandom(DEFAULT_SEED);
    assert.equal(bad1(), bad2(), "invalid numeric seed repairs to DEFAULT_SEED");

    const stars = generateStarField(7, 5);
    assert.deepEqual(stars, generateStarField(7, 5), "same seed -> deep-equal field");
    assert.notDeepEqual(stars, generateStarField(8, 5), "different seed -> different field");
    assert.equal(stars.length, 5);
    for (const dot of stars) {
        assert.ok(dot.x >= 0 && dot.x <= 100);
        assert.ok(dot.y >= 0 && dot.y <= 100);
        assert.ok(dot.size > 0);
        assert.ok(dot.opacity >= 0 && dot.opacity <= 1);
        assert.ok(dot.durationSeconds > 0);
        assert.ok(dot.delaySeconds >= 0 && dot.delaySeconds < dot.durationSeconds);
    }
    const embers = generateEmberField("warm", 4);
    assert.deepEqual(embers, generateEmberField("warm", 4));
    assert.equal(embers.length, 4);

    assert.equal(generateStarField(1).length, DEFAULT_STAR_COUNT);
    assert.equal(generateEmberField(1).length, DEFAULT_EMBER_COUNT);
    assert.equal(generateStarField(1, 9999).length, MAX_BACKGROUND_FIELD_DOTS, "count clamped");
    assert.equal(generateStarField(1, 0).length, 0);
    assert.equal(generateStarField(1, -3).length, 0);
    assert.equal(generateStarField(1, 3.9).length, 3, "count truncated");
    assert.equal(
        generateStarField(1, "many").length,
        DEFAULT_STAR_COUNT,
        "invalid count -> default"
    );

    assert.deepEqual(generateAnimatedBackgroundField("stars", 7, 5), stars);
    assert.deepEqual(generateAnimatedBackgroundField("embers", "warm", 4), embers);
    assert.deepEqual(generateAnimatedBackgroundField("aurora", 7, 5), []);
    assert.deepEqual(generateAnimatedBackgroundField("bogus", 7, 5), []);
});

test("CSS: every animated kind emits keyframes, a class rule, theme vars, and its animation", () => {
    for (const kind of ["aurora", "stars", "mesh", "grid-drift", "embers"]) {
        const css = buildAnimatedBackgroundCss({ kind, seed: 11 });
        assert.ok(css.includes(`@keyframes sf-bg-${kind}`), `${kind} keyframes`);
        assert.ok(css.includes(".sf-animated-background"), `${kind} class rule`);
        assert.ok(css.includes("var(--sf-bg-a"), `${kind} uses --sf-bg-a`);
        assert.ok(css.includes("var(--sf-bg-b"), `${kind} uses --sf-bg-b`);
        assert.ok(css.includes(`animation:sf-bg-${kind} `), `${kind} animation shorthand`);
        assert.ok(!css.includes("animation:none"), `${kind} is actually animated`);
        assert.ok(css.includes("opacity:0.85"), `${kind} carries default opacity`);
    }
    assert.ok(
        buildAnimatedBackgroundCss({ kind: "stars", seed: 3 }).includes(
            "radial-gradient(circle at "
        )
    );
    assert.ok(
        buildAnimatedBackgroundCss({ kind: "embers", seed: 3 }).includes(
            "radial-gradient(circle at "
        )
    );
});

test("CSS: none is empty, static-gradient is a motionless gradient rule", () => {
    assert.equal(buildAnimatedBackgroundCss({ kind: "none" }), "");
    assert.equal(buildAnimatedBackgroundCss(null), "", "default kind none -> empty");
    assert.equal(buildAnimatedBackgroundCss("none"), "");
    const css = buildAnimatedBackgroundCss({ kind: "static-gradient", opacity: 0.4 });
    assert.ok(css.includes(".sf-animated-background{"));
    assert.ok(css.includes("linear-gradient(135deg,var(--sf-bg-a"));
    assert.ok(css.includes("opacity:0.4"));
    assert.ok(!css.includes("@keyframes"), "static-gradient has no keyframes");
    assert.ok(!css.includes("animation:sf-bg"), "static-gradient has no motion");
});

test("CSS: reducedMotion, forceStatic (option or settings), and speed 0 all disable animation", () => {
    for (const kind of ["aurora", "stars", "mesh", "grid-drift", "embers"]) {
        for (const [label, settings, options] of [
            ["reducedMotion", { kind }, { reducedMotion: true }],
            ["forceStatic option", { kind }, { forceStatic: true }],
            ["forceStatic settings", { kind, forceStatic: true }, {}],
            ["speed 0", { kind, speed: 0 }, {}]
        ]) {
            const css = buildAnimatedBackgroundCss(settings, options);
            assert.ok(!css.includes("@keyframes"), `${kind} via ${label}: no keyframes`);
            assert.ok(css.includes("animation:none"), `${kind} via ${label}: static fallback`);
            assert.ok(
                css.includes("linear-gradient(135deg"),
                `${kind} via ${label}: gradient fallback`
            );
        }
        const still = buildStaticAnimatedBackgroundCss({ kind, speed: 2 });
        assert.ok(!still.includes("@keyframes"), `${kind} static variant: no keyframes`);
        assert.ok(still.includes("animation:none"));
    }
    assert.equal(buildStaticAnimatedBackgroundCss({ kind: "none" }), "");
    const moving = buildAnimatedBackgroundCss({ kind: "aurora" }, { reducedMotion: false });
    assert.ok(moving.includes("@keyframes sf-bg-aurora"), "reducedMotion:false stays animated");
});

test("CSS: speed scales durations from the slow per-preset bases", () => {
    assert.ok(
        buildAnimatedBackgroundCss({ kind: "aurora", speed: 2 }).includes(
            "animation:sf-bg-aurora 21s "
        )
    );
    assert.ok(
        buildAnimatedBackgroundCss({ kind: "aurora", speed: 0.5 }).includes(
            "animation:sf-bg-aurora 84s "
        )
    );
    assert.ok(
        buildAnimatedBackgroundCss({ kind: "aurora", speed: 1 }).includes(
            "animation:sf-bg-aurora 42s "
        )
    );
    assert.ok(
        buildAnimatedBackgroundCss({ kind: "embers", speed: 2 }).includes(
            "animation:sf-bg-embers 9s "
        )
    );
    assert.ok(
        buildAnimatedBackgroundCss({ kind: "grid-drift", speed: 1 }).includes(
            "animation:sf-bg-grid-drift 30s "
        )
    );
});

test("CSS: colors come from settings/options as validated vars; junk cannot inject", () => {
    const fromSettings = buildAnimatedBackgroundCss({
        kind: "mesh",
        colorA: "#112233",
        colorB: "#445566"
    });
    assert.ok(fromSettings.includes("--sf-bg-a:#112233;"));
    assert.ok(fromSettings.includes("--sf-bg-b:#445566;"));
    const fromOptions = buildAnimatedBackgroundCss(
        { kind: "mesh", colorA: "#112233" },
        { colorA: "rgb(1, 2, 3)" }
    );
    assert.ok(fromOptions.includes("--sf-bg-a:rgb(1, 2, 3);"), "option color beats settings color");
    assert.ok(!fromOptions.includes("--sf-bg-b:"), "unset color stays a theme var reference");
    const hostile = buildAnimatedBackgroundCss(
        { kind: "aurora", colorA: "red; } body{display:none}" },
        { colorB: "url(javascript:alert(1))" }
    );
    assert.ok(!hostile.includes("display:none"));
    assert.ok(!hostile.includes("javascript:"));
    assert.ok(!hostile.includes("--sf-bg-a:"), "invalid colors fall back to theme vars");
    assert.ok(!hostile.includes("--sf-bg-b:"));
});

test("CSS: class name is validated and seeded star/ember output is deterministic", () => {
    const custom = buildAnimatedBackgroundCss({ kind: "aurora" }, { className: "home-bg" });
    assert.ok(custom.startsWith(".home-bg{"));
    const hostile = buildAnimatedBackgroundCss({ kind: "aurora" }, { className: "x{evil}" });
    assert.ok(hostile.startsWith(".sf-animated-background{"));
    assert.ok(!hostile.includes("evil"));

    const starsA = buildAnimatedBackgroundCss({ kind: "stars", seed: 21 });
    const starsB = buildAnimatedBackgroundCss({ kind: "stars", seed: 21 });
    assert.equal(starsA, starsB, "same settings seed -> identical CSS");
    assert.notEqual(starsA, buildAnimatedBackgroundCss({ kind: "stars", seed: 22 }));
    assert.equal(
        starsA,
        buildAnimatedBackgroundCss({ kind: "stars", seed: 999 }, { seed: 21 }),
        "options.seed overrides settings.seed"
    );
    const embersA = buildAnimatedBackgroundCss({ kind: "embers", seed: "warm" });
    assert.equal(embersA, buildAnimatedBackgroundCss({ kind: "embers", seed: "warm" }));
    assert.ok(
        buildAnimatedBackgroundCss({ kind: "stars" }, { dotCount: 3 }).includes(
            "radial-gradient(circle at "
        ),
        "dotCount override honored"
    );
    const emptied = buildAnimatedBackgroundCss({ kind: "stars" }, { dotCount: 0 });
    assert.ok(!emptied.includes("@keyframes"), "zero dots degrade to static gradient");
    assert.ok(emptied.includes("animation:none"));
});
