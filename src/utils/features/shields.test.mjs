import assert from "node:assert/strict";
import test from "node:test";
import {
    MAX_SHIELDS_SITES,
    MAX_SHIELD_BLOCKS,
    MAX_SHIELD_BLOCKS_PER_HOST,
    MAX_SHIELD_RULES,
    MAX_SHIELD_RULE_LENGTH,
    MAX_SHIELD_TOP_HOSTS,
    MAX_SHIELD_WILDCARDS,
    createShieldsState,
    getShieldsSettingsForHost,
    matchShieldRule,
    matchShields,
    parseShieldRules,
    parseShieldsSettings,
    recordShieldBlock,
    resetShieldsCounters,
    serializeShieldsSettings,
    setShieldsSettings,
    summarizeShields
} from "./shields.ts";

const filters = (text, options) => parseShieldRules(text, options).map((rule) => rule.raw);

test("parses mixed line endings, comments, case, exceptions and canonical duplicates", () => {
    const rules = parseShieldRules(
        " ! ignored\r\n  ||ADS.Test^ \r||ads.test.^\n@@||Ads.test^\n /Banner*.PNG^\n/banner*.png^"
    );
    assert.deepEqual(
        rules.map((r) => r.raw),
        ["||ads.test^", "@@||ads.test^", "/banner*.png^"]
    );
    assert.equal(rules[0].domain, "ads.test");
    assert.equal(rules[0].allow, false);
    assert.equal(rules[1].allow, true);
    assert.equal(rules[2].pattern, "/banner*.png");
    assert.equal(rules[2].separator, true);
});

test("skips unsupported syntax rather than partially applying filters", () => {
    for (const input of [null, undefined, 2, {}, ["ad"]])
        assert.deepEqual(parseShieldRules(input), []);
    const rejected = [
        "/ads.*/",
        "@@/pixel/",
        "site.test##.ad",
        "#@#banner",
        "ad$script",
        "@@||ad.test^$image",
        "||ads.test/path^",
        "||^",
        "@@",
        "^",
        "*",
        "a^b",
        "a b",
        "|bad",
        "a\0b"
    ];
    assert.deepEqual(filters(rejected.join("\n")), []);
});

test("caps unique filters, whole line length and wildcard count without truncating", () => {
    assert.deepEqual(filters("longer\nOne\none\n! skip\nTwo\nabc", { maxRules: 2, maxLength: 3 }), [
        "one",
        "two"
    ]);
    assert.deepEqual(filters("a", { maxRules: 0 }), []);
    assert.deepEqual(filters("a", { maxLength: -1 }), []);
    const full = "a".repeat(MAX_SHIELD_RULE_LENGTH);
    const stars = "a*".repeat(MAX_SHIELD_WILDCARDS);
    assert.deepEqual(filters(`${full}\n${full}b\n${stars}\n${stars}*`, { maxLength: 99999 }), [
        full,
        stars
    ]);
    const many = Array.from({ length: MAX_SHIELD_RULES + 2 }, (_, i) => `rule${i}`).join("\n");
    assert.equal(parseShieldRules(many, { maxRules: 99999 }).length, MAX_SHIELD_RULES);
});

test("domain filters match only hostname suffixes at label boundaries", () => {
    const rules = parseShieldRules("||ads.test^");
    for (const url of [
        "https://ads.test",
        "http://CDN.Ads.TEST.:8080/a",
        "https://a.b.ads.test/"
    ]) {
        assert.equal(matchShieldRule(url, rules), rules[0]);
    }
    for (const url of [
        "https://badads.test",
        "https://ads.test.example",
        "https://x.test/ads.test?next=ads.test"
    ]) {
        assert.equal(matchShieldRule(url, rules), null);
    }
});

test("bare host and path patterns match substrings; wildcard pieces stay literal and ordered", () => {
    const rules = parseShieldRules("ads.test/IMAGES\n/pixel*id=*a+b.js^");
    assert.equal(matchShieldRule("https://cdn.ads.test/images/icon", rules), rules[0]);
    assert.equal(matchShieldRule("https://t.test/pixel?id=42a+b.js&ok", rules), rules[1]);
    assert.equal(matchShieldRule("https://t.test/pixelid=a+b.js", rules), rules[1]);
    assert.equal(matchShieldRule("https://t.test/pixel?id=aaabXjs", rules), null);
    assert.equal(matchShieldRule("https://t.test/id=/pixel/a+b.js", rules), null);
});

test("separator checks the end of a match, including later occurrences", () => {
    const rules = parseShieldRules("banner^");
    for (const tail of ["", "?q", "/", ":1", "&q", "s/banner!"]) {
        assert.equal(matchShieldRule(`https://a.test/banner${tail}`, rules), rules[0]);
    }
    for (const tail of ["s", "2", ".js", "-", "_", "%20"]) {
        assert.equal(matchShieldRule(`https://a.test/banner${tail}`, rules), null);
    }
});

test("invalid requests, credentials, non-web schemes and fragments cannot trigger filters", () => {
    const rules = parseShieldRules("ads");
    for (const url of [
        null,
        {},
        7,
        "ads",
        "ftp://ads.test",
        "https://user:pwd@ads.test",
        "https://a.test/#ads",
        `https://ads.test/${"a".repeat(4096)}`
    ]) {
        assert.equal(matchShieldRule(url, rules), null);
        assert.equal(matchShields(url, { adRules: rules }).blocked, false);
    }
});

test("the first exception beats any matching block, even in the other category", () => {
    const url = "https://ads.test/good.js";
    const rules = parseShieldRules("ads\n@@/good.js\n@@ads.test\n||ads.test^");
    assert.equal(matchShieldRule(url, rules), rules[1]);
    const block = parseShieldRules("||ads.test^");
    for (const [adRules, trackerRules] of [
        [block, rules],
        [rules, block]
    ]) {
        assert.deepEqual(matchShields(url, { adRules, trackerRules }), {
            blocked: false,
            reason: null,
            rule: rules[1]
        });
    }
    assert.deepEqual(matchShields(url, { adRules: block, trackerRules: block }), {
        blocked: true,
        reason: "ad",
        rule: block[0]
    });
});

test("documents and their exact host always pass, including different ports", () => {
    const rules = parseShieldRules("test");
    const request = { documentHost: "NEWS.Test.", adRules: rules, trackerRules: rules };
    const pass = { blocked: false, reason: null, rule: null };
    assert.deepEqual(matchShields("https://other.test/", { ...request, type: "document" }), pass);
    assert.deepEqual(matchShields("http://news.test:8080/ad", request), pass);
});

test("only tracker blocks exempt children of the document host", () => {
    const rules = parseShieldRules("test");
    const request = { documentHost: "news.test", adRules: [], trackerRules: rules };
    const child = "https://cdn.news.test/track";
    assert.equal(matchShields(child, request).blocked, false);
    assert.equal(matchShields(child, { ...request, adRules: rules }).reason, "ad");
    assert.equal(matchShields("https://badnews.test/", request).reason, "tracker");
    assert.equal(matchShields("https://sports.test/", request).reason, "tracker");
});

test("defaults, explicit empty lists and independent switches apply to subresources", () => {
    const ad = "https://pagead.doubleclick.net/x";
    const tracker = "https://www.google-analytics.com/x";
    assert.equal(matchShields(ad).reason, "ad");
    assert.equal(matchShields(tracker).reason, "tracker");
    assert.equal(matchShields(ad, { adRules: [] }).blocked, false);
    assert.equal(matchShields(tracker, { trackerRules: [] }).blocked, false);
    for (const [settings, ads, trackers] of [
        [{ enabled: false }, false, false],
        [{ blockAds: false }, false, true],
        [{ blockTrackers: false }, true, false]
    ]) {
        assert.equal(matchShields(ad, { settings }).blocked, ads);
        assert.equal(matchShields(tracker, { settings }).blocked, trackers);
    }
    const settings = setShieldsSettings([], "news.test", { enabled: false });
    assert.equal(matchShields(ad, { settings, documentHost: "today.news.test" }).blocked, false);
    assert.equal(matchShields(ad, { settings, documentHost: "other.test" }).blocked, true);
});

test("settings repair booleans, reject non-host keys, strip unknown fields and round trip", () => {
    const invalid = [
        "https://a.test",
        "a.test/",
        "me@a.test",
        "a.test:80",
        "a.test?",
        "a.test#x",
        "a..test",
        "-bad.test",
        "a b",
        "*.test",
        "a".repeat(64),
        null
    ];
    const raw = [
        null,
        ...invalid.map((host) => ({ host })),
        { host: " News.Test. ", enabled: 0, blockAds: false, blockTrackers: "false", extra: 9 },
        { host: "news.test", enabled: false }
    ];
    const expected = [{ host: "news.test", enabled: true, blockAds: false, blockTrackers: true }];
    assert.deepEqual(parseShieldsSettings({ settings: raw }), expected);
    const encoded = serializeShieldsSettings(raw);
    assert.deepEqual(JSON.parse(encoded), expected);
    assert.deepEqual(parseShieldsSettings(encoded), expected);
    for (const bad of ["{", "null", 7, {}, null]) assert.deepEqual(parseShieldsSettings(bad), []);
});

test("host keys normalize IDNs and bracketed IPv6 consistently with URL matching", () => {
    const list = parseShieldsSettings([{ host: "bücher.test" }, { host: "[0:0::1]" }]);
    assert.deepEqual(
        list.map((entry) => entry.host),
        ["xn--bcher-kva.test", "[::1]"]
    );
    const rules = parseShieldRules("||bücher.test^");
    assert.equal(matchShieldRule("https://xn--bcher-kva.test", rules), rules[0]);
});

test("most specific site wins regardless of order; new overrides inherit their parent", () => {
    const base = Object.freeze([
        Object.freeze({ host: "test.site", enabled: true, blockAds: false, blockTrackers: true })
    ]);
    const next = setShieldsSettings(base, "News.Test.Site", {
        blockTrackers: false,
        host: "wrong.site"
    });
    const child = { host: "news.test.site", enabled: true, blockAds: false, blockTrackers: false };
    assert.deepEqual(getShieldsSettingsForHost([...next].reverse(), "cdn.news.test.site"), child);
    assert.deepEqual(getShieldsSettingsForHost(next, "badnews.test.site"), base[0]);
    assert.deepEqual(getShieldsSettingsForHost(next, "other.site"), {
        host: "other.site",
        enabled: true,
        blockAds: true,
        blockTrackers: true
    });
    assert.deepEqual(setShieldsSettings(next, "bad/path", { enabled: false }), next);
    assert.equal(base.length, 1);
    assert.deepEqual(setShieldsSettings(next, child.host, { enabled: false, blockAds: "yes" })[0], {
        ...child,
        enabled: false
    });
    assert.deepEqual(next[0], child);
});

test("site cap retains a new edit and drops the oldest site", () => {
    const raw = Array.from({ length: MAX_SHIELDS_SITES + 2 }, (_, i) => ({ host: `s${i}.test` }));
    const entries = parseShieldsSettings(raw);
    assert.equal(entries.length, MAX_SHIELDS_SITES);
    const updated = setShieldsSettings(entries, "new.test", { enabled: false });
    assert.equal(updated.length, MAX_SHIELDS_SITES);
    assert.equal(updated[0].host, "new.test");
    assert.equal(
        updated.some((entry) => entry.host === entries.at(-1).host),
        false
    );
});

test("counters track reasons, rank ties by host and reset immutably", () => {
    const start = createShieldsState();
    let state = start;
    for (const [host, reason] of [
        ["b.test", "tracker"],
        ["c.test", "ad"],
        ["C.TEST.", "tracker"],
        ["a.test", "tracker"]
    ]) {
        state = recordShieldBlock(state, { host, reason, now: 10.5 });
    }
    assert.deepEqual(start.blocks, []);
    assert.deepEqual(state.blocks[0], { host: "a.test", reason: "tracker", at: 10 });
    assert.deepEqual(summarizeShields(state), {
        total: 4,
        ads: 1,
        trackers: 3,
        topHosts: [
            { host: "c.test", count: 2 },
            { host: "a.test", count: 1 },
            { host: "b.test", count: 1 }
        ]
    });
    assert.deepEqual(resetShieldsCounters(state), start);
    assert.equal(state.blocks.length, 4);
});

test("invalid counter inputs cannot introduce URLs, unknown reasons or invalid times", () => {
    const state = {
        blocks: [null, { host: "a.test", reason: "other" }, { host: "a.test/path", reason: "ad" }]
    };
    const repaired = recordShieldBlock(state, { host: "b.test", reason: "ad", now: Infinity });
    assert.deepEqual(repaired.blocks, [{ host: "b.test", reason: "ad", at: 0 }]);
    assert.deepEqual(
        recordShieldBlock(repaired, { host: "https://b.test", reason: "ad" }),
        repaired
    );
    assert.deepEqual(recordShieldBlock(repaired, { host: "b.test", reason: "bad" }), repaired);
});

test("a noisy host evicts only its oldest blocks, independent of clock order", () => {
    let state = recordShieldBlock(createShieldsState(), { host: "quiet.test", reason: "tracker" });
    for (let i = 0; i <= MAX_SHIELD_BLOCKS_PER_HOST; i++) {
        state = recordShieldBlock(state, {
            host: "loud.test",
            reason: i === 0 ? "tracker" : "ad",
            now: 500 - i
        });
    }
    const summary = summarizeShields(state);
    assert.equal(summary.total, MAX_SHIELD_BLOCKS_PER_HOST + 1);
    assert.equal(summary.ads, MAX_SHIELD_BLOCKS_PER_HOST);
    assert.equal(summary.trackers, 1);
    assert.equal(state.blocks.at(-1).host, "quiet.test");
});

test("global retention and top host display limits are independent", () => {
    const blocks = Array.from({ length: MAX_SHIELD_BLOCKS }, (_, i) => ({
        host: `s${i}.test`,
        reason: "tracker",
        at: 1
    }));
    const state = recordShieldBlock({ blocks }, { host: "s0.test", reason: "ad" });
    assert.equal(state.blocks.length, MAX_SHIELD_BLOCKS);
    assert.equal(state.blocks.at(-1).host, blocks.at(-2).host);
    const summary = summarizeShields(state);
    assert.equal(summary.total, MAX_SHIELD_BLOCKS);
    assert.equal(summary.trackers, MAX_SHIELD_BLOCKS - 1);
    assert.equal(summary.topHosts.length, MAX_SHIELD_TOP_HOSTS);
    assert.deepEqual(summary.topHosts[0], { host: "s0.test", count: 2 });
});
