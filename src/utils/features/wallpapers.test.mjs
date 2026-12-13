import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_WALLPAPER_PRESET_ID,
    DEFAULT_WALLPAPER_SETTING,
    MAX_WALLPAPER_DATA_URI_LENGTH,
    MAX_WALLPAPER_URL_LENGTH,
    WALLPAPER_PRESETS,
    getWallpaperPreset,
    isWallpaperPresetId,
    parseWallpaperSetting,
    sanitizeWallpaperUrl,
    serializeWallpaperSetting,
    wallpaperCssForUrl
} from "./wallpapers.ts";

const PRESET_IDS = [
    "dusk",
    "slate-mesh",
    "deep-forest",
    "warm-sand",
    "mono-ink",
    "aurora-dim",
    "night-waves",
    "paper-grid"
];

test("presets are 8 tasteful, uniquely identified, fully described entries", () => {
    assert.equal(WALLPAPER_PRESETS.length, 8);
    assert.deepEqual(
        WALLPAPER_PRESETS.map((p) => p.id),
        PRESET_IDS
    );
    assert.equal(new Set(WALLPAPER_PRESETS.map((p) => p.id)).size, 8, "ids unique");
    for (const preset of WALLPAPER_PRESETS) {
        assert.equal(typeof preset.label, "string", preset.id);
        assert.ok(preset.label.trim().length > 0, preset.id);
        assert.ok(preset.kind === "gradient" || preset.kind === "svg", preset.id);
        assert.equal(typeof preset.cssBackground, "string", preset.id);
        assert.ok(preset.cssBackground.trim().length > 0, `${preset.id} cssBackground non-empty`);
        assert.equal(typeof preset.dark, "boolean", preset.id);
        assert.ok(Array.isArray(preset.preview) && preset.preview.length >= 2, preset.id);
        assert.equal(
            preset.previewColors,
            preset.preview,
            `${preset.id} previewColors aliases preview`
        );
        for (const color of preset.preview)
            assert.match(color, /^#[0-9a-f]{6}$/i, `${preset.id}:${color}`);
        assert.ok(Object.isFrozen(preset), `${preset.id} frozen`);
        assert.ok(Object.isFrozen(preset.preview), `${preset.id} preview frozen`);
        if (preset.kind === "gradient")
            assert.ok(preset.cssBackground.includes("gradient("), preset.id);
        if (preset.kind === "svg") {
            assert.match(preset.cssBackground, /^.*url\("data:image\/svg\+xml,/, preset.id);
        }
    }
    // Known dark/light split: dark presets need light overlays, light ones do not.
    assert.equal(getWallpaperPreset("dusk").dark, true);
    assert.equal(getWallpaperPreset("aurora-dim").dark, true);
    assert.equal(getWallpaperPreset("warm-sand").dark, false);
    assert.equal(getWallpaperPreset("mono-ink").dark, false);
    assert.equal(getWallpaperPreset("paper-grid").dark, false);
    assert.equal(getWallpaperPreset("night-waves").kind, "svg");
});

test("getWallpaperPreset/isWallpaperPresetId are exact-after-trim and safe on junk", () => {
    assert.equal(getWallpaperPreset("dusk"), WALLPAPER_PRESETS[0]);
    assert.equal(getWallpaperPreset("  dusk  ")?.id, "dusk", "surrounding whitespace trimmed");
    assert.equal(isWallpaperPresetId("slate-mesh"), true);
    assert.equal(isWallpaperPresetId("  mono-ink "), true);
    for (const bad of ["DUSK", "", "   ", "nope", "duskx", null, undefined, 42, {}, [], true]) {
        assert.equal(getWallpaperPreset(bad), null, String(bad));
        assert.equal(isWallpaperPresetId(bad), false, String(bad));
    }
});

test("sanitizeWallpaperUrl accepts canonical credential-free https image URLs", () => {
    assert.equal(
        sanitizeWallpaperUrl("https://images.example.com/wallpaper.jpg?v=2"),
        "https://images.example.com/wallpaper.jpg?v=2"
    );
    assert.equal(
        sanitizeWallpaperUrl("https://EXAMPLE.com/Path/Wall.PNG"),
        "https://example.com/Path/Wall.PNG"
    );
    assert.equal(
        sanitizeWallpaperUrl("https://example.com"),
        "https://example.com/",
        "implicit slash canonicalized"
    );
    assert.equal(
        sanitizeWallpaperUrl("https://images.example.com/wallpaper?size=large"),
        "https://images.example.com/wallpaper?size=large",
        "extensionless CDN URLs accepted"
    );
    assert.equal(
        sanitizeWallpaperUrl(" https://example.com/a.webp "),
        "https://example.com/a.webp",
        "outer whitespace trimmed"
    );
    assert.equal(
        sanitizeWallpaperUrl("https://example.com/a(1).jpg"),
        "https://example.com/a(1).jpg"
    );
    assert.equal(sanitizeWallpaperUrl("https://example.com/a.svg"), "https://example.com/a.svg");
});

test("sanitizeWallpaperUrl rejects http (https-only), credentials, schemes, and junk", () => {
    const rejected = [
        "http://example.com/wallpaper.jpg", // https-only: http rejected outright
        "https://user:pass@example.com/wallpaper.jpg",
        "https://user@example.com/wallpaper.jpg",
        "ftp://example.com/wallpaper.jpg",
        "javascript:alert(1)",
        "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
        "/wallpaper.jpg",
        "//example.com/wallpaper.jpg",
        "wallpaper.jpg",
        "not a url",
        "",
        "   ",
        "https://example.com/pa ge.jpg",
        'https://example.com/a".jpg',
        "https://example.com/a'.jpg",
        "https://example.com/a`.jpg",
        "https://example.com/a\\.jpg",
        "https://example.com/<script>.jpg",
        "https://example.com/a.jpg\nbackground:red",
        null,
        undefined,
        42,
        {},
        []
    ];
    for (const bad of rejected) assert.equal(sanitizeWallpaperUrl(bad), null, String(bad));
});

test("sanitizeWallpaperUrl enforces the image-extension + length rules for https", () => {
    for (const ext of ["page.html", "notes.txt", "archive.zip", "image.php", "noext."]) {
        assert.equal(sanitizeWallpaperUrl(`https://example.com/${ext}`), null, ext);
    }
    assert.equal(
        sanitizeWallpaperUrl("https://example.com/.jpg"),
        null,
        "extension with empty stem"
    );
    const atCap = `https://example.com/${"a".repeat(MAX_WALLPAPER_URL_LENGTH - "https://example.com/.jpg".length)}.jpg`;
    assert.equal(atCap.length, MAX_WALLPAPER_URL_LENGTH);
    assert.equal(sanitizeWallpaperUrl(atCap), atCap);
    assert.equal(sanitizeWallpaperUrl(`${atCap}x`), null, "one char over cap rejected");
});

test("sanitizeWallpaperUrl accepts allowlisted data:image URIs within the size cap", () => {
    const png =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
    assert.equal(sanitizeWallpaperUrl(png), png);
    assert.equal(
        sanitizeWallpaperUrl("DATA:IMAGE/PNG;base64,AAAA"),
        "data:image/png;base64,AAAA",
        "scheme/mime lowercased"
    );
    const svgPercent =
        "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20width%3D%2210%22%20height%3D%2210%22%2F%3E%3C%2Fsvg%3E";
    assert.equal(sanitizeWallpaperUrl(svgPercent), svgPercent);
    const svgBase64 = `data:image/svg+xml;base64,${Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>", "utf8").toString("base64")}`;
    assert.equal(sanitizeWallpaperUrl(svgBase64), svgBase64);
    const svgCharset = "data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C%2Fsvg%3E";
    assert.equal(sanitizeWallpaperUrl(svgCharset), svgCharset);
    const webp = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    assert.equal(sanitizeWallpaperUrl(webp), webp);
});

test("sanitizeWallpaperUrl rejects bad data URIs: mime, encoding, content, and size cap", () => {
    const rejected = [
        "data:text/html,%3Chtml%3E",
        "data:image/png,%3Csvg%3E", // raster must be base64
        "data:image/svg+xml,%3Chtml%3E%3C%2Fhtml%3E", // no <svg root after decoding
        "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'></svg>", // raw markup rejected
        "data:image/png;base64,not*base64!",
        "data:image/png;base64,AAAAA", // length % 4 === 1
        "data:image/png;base64,A===", // malformed padding
        "data:image/png;base64,", // empty payload
        "data:image/png;base64", // no payload separator
        "data:image/png;foo=bar;base64,AAAA",
        "data:image/png;charset=utf-16;base64,AAAA",
        "data:image/svg+xml,%3Csvg%ZZ%3E", // malformed percent escape
        "data:;base64,AAAA",
        "data:,AAAA"
    ];
    for (const bad of rejected) assert.equal(sanitizeWallpaperUrl(bad), null, bad);
    assert.equal(
        sanitizeWallpaperUrl("data:image/svg+xml,%3Csvg%3E%22"),
        "data:image/svg+xml,%3Csvg%3E%22",
        "percent-encoded quote decodes to a quote but stays encoded in the emitted URL"
    );

    const oversize = `data:image/png;base64,${"A".repeat(MAX_WALLPAPER_DATA_URI_LENGTH)}`;
    assert.ok(oversize.length > MAX_WALLPAPER_DATA_URI_LENGTH);
    assert.equal(sanitizeWallpaperUrl(oversize), null, "data URI char cap");
});

test("wallpaperCssForUrl emits declarations with the URL safely quoted", () => {
    assert.equal(
        wallpaperCssForUrl("https://example.com/wall.jpg"),
        'background-image: url("https://example.com/wall.jpg"); background-position: center; background-size: cover; background-repeat: no-repeat;'
    );
    assert.equal(
        wallpaperCssForUrl("https://example.com/a(1).jpg"),
        'background-image: url("https://example.com/a(1).jpg"); background-position: center; background-size: cover; background-repeat: no-repeat;',
        "parentheses inside a quoted url() cannot break out"
    );
    assert.equal(
        wallpaperCssForUrl("https://EXAMPLE.com/Wall.JPG", { blur: 4, dim: 50 }),
        'background-image: linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5)), url("https://example.com/Wall.JPG"); background-position: center; background-size: cover; background-repeat: no-repeat; filter: blur(4px);'
    );
});

test("wallpaperCssForUrl cannot be broken out of via quotes or newlines", () => {
    const attacks = [
        'https://example.com/a.jpg");background:red',
        'https://example.com/a.jpg")',
        'https://example.com/a.jpg"\nbackground: red',
        "https://example.com/a.jpg\ninjected",
        "https://example.com/a.jpg; background:red",
        "http://example.com/a.jpg",
        "https://user:pass@example.com/a.jpg",
        "javascript:alert(1)",
        "",
        null,
        undefined,
        42,
        {}
    ];
    for (const attack of attacks) assert.equal(wallpaperCssForUrl(attack), "", String(attack));
    // A data URI keeps working through the same quoting path.
    const css = wallpaperCssForUrl("data:image/png;base64,AAAA");
    assert.equal(
        css,
        'background-image: url("data:image/png;base64,AAAA"); background-position: center; background-size: cover; background-repeat: no-repeat;'
    );
});

test("wallpaperCssForUrl clamps blur/dim and ignores non-numeric options", () => {
    const url = "https://example.com/wall.jpg";
    assert.ok(
        wallpaperCssForUrl(url, { blur: 999 }).endsWith("filter: blur(40px);"),
        "blur clamped to 40"
    );
    assert.ok(
        wallpaperCssForUrl(url, { blur: -5 }).includes("filter") === false,
        "negative blur omitted"
    );
    assert.ok(
        wallpaperCssForUrl(url, { blur: 2.6 }).endsWith("filter: blur(3px);"),
        "blur rounded"
    );
    assert.ok(
        wallpaperCssForUrl(url, { dim: 999 }).includes("rgba(0, 0, 0, 1)"),
        "dim clamped to 100%"
    );
    assert.ok(
        wallpaperCssForUrl(url, { dim: 25 }).includes("rgba(0, 0, 0, 0.25)"),
        "dim percent to alpha"
    );
    assert.equal(
        wallpaperCssForUrl(url, { dim: -10 }),
        wallpaperCssForUrl(url),
        "negative dim omitted"
    );
    assert.equal(
        wallpaperCssForUrl(url, { blur: "8", dim: "50" }),
        wallpaperCssForUrl(url),
        "string options ignored"
    );
    assert.equal(
        wallpaperCssForUrl(url, { blur: Number.NaN, dim: Infinity }),
        wallpaperCssForUrl(url),
        "non-finite ignored"
    );
    assert.equal(wallpaperCssForUrl(url, null), wallpaperCssForUrl(url), "null options");
    assert.equal(wallpaperCssForUrl(url, "junk"), wallpaperCssForUrl(url), "non-object options");
});

test("parseWallpaperSetting accepts objects, JSON strings, and bare strings", () => {
    assert.deepEqual(parseWallpaperSetting({ kind: "preset", id: "deep-forest" }), {
        kind: "preset",
        id: "deep-forest"
    });
    assert.deepEqual(parseWallpaperSetting({ kind: "preset", presetId: "mono-ink" }), {
        kind: "preset",
        id: "mono-ink"
    });
    assert.deepEqual(
        parseWallpaperSetting({ kind: "custom", url: "https://EXAMPLE.com/Wall.JPG" }),
        {
            kind: "custom",
            url: "https://example.com/Wall.JPG"
        }
    );
    assert.deepEqual(parseWallpaperSetting({ kind: "none", extra: 1 }), { kind: "none" });
    assert.deepEqual(
        parseWallpaperSetting('{"kind":"preset","id":"warm-sand","evil":"<script>"}'),
        {
            kind: "preset",
            id: "warm-sand"
        }
    );
    assert.deepEqual(parseWallpaperSetting("aurora-dim"), { kind: "preset", id: "aurora-dim" });
    assert.deepEqual(parseWallpaperSetting(" https://example.com/wall.png "), {
        kind: "custom",
        url: "https://example.com/wall.png"
    });
    assert.deepEqual(
        parseWallpaperSetting({ id: "slate-mesh" }),
        { kind: "preset", id: "slate-mesh" },
        "id-only rescue"
    );
    assert.deepEqual(
        parseWallpaperSetting({ url: "https://example.com/x.avif" }),
        {
            kind: "custom",
            url: "https://example.com/x.avif"
        },
        "url-only rescue"
    );
    assert.deepEqual(
        parseWallpaperSetting({ kind: "bogus", id: "dusk" }),
        { kind: "preset", id: "dusk" },
        "unknown kind rescued via id"
    );
});

test("parseWallpaperSetting repairs junk to none and bad preset ids to the default preset", () => {
    const none = { kind: "none" };
    for (const raw of [
        null,
        undefined,
        42,
        true,
        [],
        "",
        "   ",
        "none",
        "NONE",
        "bogus",
        "DUSK",
        "http://example.com/wall.jpg",
        '{"kind":',
        "[1,2]",
        {},
        { kind: "bogus" },
        { kind: "bogus", id: "nope" },
        { kind: "custom" },
        { kind: "custom", url: "http://example.com/wall.jpg" },
        { kind: "custom", url: "javascript:alert(1)" },
        { url: "not a url" }
    ]) {
        assert.deepEqual(parseWallpaperSetting(raw), none, JSON.stringify(raw));
    }
    const defaultPreset = { kind: "preset", id: DEFAULT_WALLPAPER_PRESET_ID };
    assert.equal(DEFAULT_WALLPAPER_PRESET_ID, "dusk");
    assert.deepEqual(DEFAULT_WALLPAPER_SETTING, defaultPreset);
    for (const raw of [
        { kind: "preset" },
        { kind: "preset", id: "nope" },
        { kind: "preset", id: null },
        { kind: "preset", id: 42 },
        { kind: "preset", id: "DUSK" },
        '{"kind":"preset","id":"gone"}'
    ]) {
        assert.deepEqual(parseWallpaperSetting(raw), defaultPreset, JSON.stringify(raw));
    }
    // Each parse returns a fresh object; mutating one cannot poison later parses.
    const first = parseWallpaperSetting({ kind: "preset", id: "nope" });
    first.id = "hacked";
    assert.deepEqual(parseWallpaperSetting({ kind: "preset", id: "nope" }), defaultPreset);
});

test("serializeWallpaperSetting sanitizes and round-trips through parse", () => {
    const settings = [
        { kind: "preset", id: "night-waves" },
        { kind: "custom", url: "https://EXAMPLE.com/Wall.JPG" },
        { kind: "none" },
        { kind: "preset", id: "gone" },
        { kind: "custom", url: "http://example.com/wall.jpg" },
        "dusk",
        "https://example.com/wall.webp",
        null,
        "junk",
        { kind: "preset", id: "paper-grid", evil: "</style>" }
    ];
    for (const setting of settings) {
        const text = serializeWallpaperSetting(setting);
        assert.equal(typeof text, "string");
        assert.deepEqual(parseWallpaperSetting(text), parseWallpaperSetting(setting), text);
        assert.equal(
            serializeWallpaperSetting(parseWallpaperSetting(text)),
            text,
            "stable under re-serialize"
        );
    }
    assert.equal(serializeWallpaperSetting(null), '{"kind":"none"}');
    assert.equal(
        serializeWallpaperSetting({ kind: "preset", id: "gone" }),
        '{"kind":"preset","id":"dusk"}'
    );
    assert.equal(
        serializeWallpaperSetting({ kind: "custom", url: "https://example.com/wall.jpg" }),
        '{"kind":"custom","url":"https://example.com/wall.jpg"}'
    );
});
