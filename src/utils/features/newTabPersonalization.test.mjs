import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_NEW_TAB_SETTINGS,
    MAX_GREETING_NAME_LENGTH,
    MAX_QUICK_LINKS,
    MAX_QUICK_LINK_TITLE_LENGTH,
    formatClock,
    greetingForHour,
    parseNewTabSettings,
    parseQuickLinks,
    sanitizeGreetingName,
    sanitizeQuickLinks,
    serializeNewTabSettings,
    serializeQuickLinks
} from "./newTabPersonalization.ts";

const DEFAULTS = {
    greetingName: "",
    showGreeting: true,
    hour12: true,
    showClock: true,
    showDate: true,
    showQuickLinks: true,
    showRecentTabs: true,
    showBookmarks: true
};

test("parseNewTabSettings defaults to greeting/clock on for bogus input, as a fresh frozen copy", () => {
    assert.deepEqual(DEFAULT_NEW_TAB_SETTINGS, DEFAULTS);
    assert.ok(Object.isFrozen(DEFAULT_NEW_TAB_SETTINGS));
    for (const raw of [null, undefined, 42, true, [], "not json", {}]) {
        assert.deepEqual(parseNewTabSettings(raw), DEFAULTS, String(raw));
    }
    const parsed = parseNewTabSettings(null);
    assert.notEqual(parsed, DEFAULT_NEW_TAB_SETTINGS);
    parsed.showClock = false;
    assert.equal(
        DEFAULT_NEW_TAB_SETTINGS.showClock,
        true,
        "mutating a result never touches the defaults"
    );
});

test("parseNewTabSettings keeps literal booleans and repairs everything else to the default", () => {
    assert.deepEqual(
        parseNewTabSettings({
            greetingName: "  Ada   Lovelace\n",
            showGreeting: false,
            hour12: false,
            showClock: false,
            showDate: false,
            showQuickLinks: false,
            showRecentTabs: false,
            showBookmarks: false
        }),
        {
            greetingName: "Ada Lovelace",
            showGreeting: false,
            hour12: false,
            showClock: false,
            showDate: false,
            showQuickLinks: false,
            showRecentTabs: false,
            showBookmarks: false
        }
    );
    // Truthy/falsy junk is not a boolean, so the defaults (all true) win.
    assert.deepEqual(
        parseNewTabSettings({
            showGreeting: 0,
            hour12: null,
            showClock: "false",
            showDate: 1,
            showQuickLinks: "no",
            showRecentTabs: {},
            showBookmarks: undefined
        }),
        DEFAULTS
    );
    // A partial object keeps the defaults for the missing fields.
    assert.deepEqual(parseNewTabSettings({ hour12: false }), { ...DEFAULTS, hour12: false });
    // Unknown fields are stripped.
    assert.deepEqual(Object.keys(parseNewTabSettings({ evil: "<script>", hour12: false })).sort(), [
        "greetingName",
        "hour12",
        "showBookmarks",
        "showClock",
        "showDate",
        "showGreeting",
        "showQuickLinks",
        "showRecentTabs"
    ]);
});

test("greeting name is a sanitized single line capped at MAX_GREETING_NAME_LENGTH", () => {
    assert.equal(MAX_GREETING_NAME_LENGTH, 40);
    assert.equal(sanitizeGreetingName("  Ada   Lovelace  "), "Ada Lovelace");
    assert.equal(sanitizeGreetingName("Ada\tByron\nKing"), "Ada Byron King");
    assert.equal(sanitizeGreetingName("A\u0007da\u001fb"), "A da b");
    assert.equal(sanitizeGreetingName(""), "");
    assert.equal(sanitizeGreetingName("   "), "");
    for (const bad of [42, null, undefined, {}, []]) {
        assert.equal(sanitizeGreetingName(bad), "", String(bad));
    }
    assert.equal(sanitizeGreetingName("x".repeat(100)), "x".repeat(40));
    assert.equal(sanitizeGreetingName(`${"y".repeat(38)} z`).length, 40);
    assert.equal(
        sanitizeGreetingName(`${"y".repeat(39)} z`),
        "y".repeat(39),
        "a space cut at the cap is trimmed"
    );
    // Same rules through parseNewTabSettings.
    assert.equal(parseNewTabSettings({ greetingName: 42 }).greetingName, "");
    assert.equal(parseNewTabSettings({ greetingName: "x".repeat(100) }).greetingName.length, 40);
});

test("parseNewTabSettings accepts JSON strings", () => {
    assert.deepEqual(parseNewTabSettings('{"greetingName":" Ada ","hour12":false}'), {
        ...DEFAULTS,
        greetingName: "Ada",
        hour12: false
    });
    assert.deepEqual(parseNewTabSettings('"just a string"'), DEFAULTS);
});

test("serializeNewTabSettings roundtrip is sanitized and idempotent", () => {
    const settings = {
        greetingName: " Grace Hopper ",
        showGreeting: true,
        hour12: false,
        showClock: true,
        showDate: false,
        showQuickLinks: true,
        showRecentTabs: false,
        showBookmarks: true,
        evil: 1
    };
    const text = serializeNewTabSettings(settings);
    assert.equal(typeof text, "string");
    assert.deepEqual(parseNewTabSettings(text), {
        greetingName: "Grace Hopper",
        showGreeting: true,
        hour12: false,
        showClock: true,
        showDate: false,
        showQuickLinks: true,
        showRecentTabs: false,
        showBookmarks: true
    });
    assert.equal(
        serializeNewTabSettings(parseNewTabSettings(text)),
        text,
        "re-serializing is stable"
    );
    assert.deepEqual(parseNewTabSettings(serializeNewTabSettings(null)), DEFAULTS);
    assert.deepEqual(parseNewTabSettings(serializeNewTabSettings("junk")), DEFAULTS);
});

test("greetingForHour buckets at 0, 11, 12, 17, 18, and 23", () => {
    assert.equal(greetingForHour(0), "Good morning");
    assert.equal(greetingForHour(11), "Good morning");
    assert.equal(greetingForHour(12), "Good afternoon");
    assert.equal(greetingForHour(17), "Good afternoon");
    assert.equal(greetingForHour(18), "Good evening");
    assert.equal(greetingForHour(23), "Good evening");
    assert.equal(greetingForHour(5), "Good morning");
    assert.equal(greetingForHour(13), "Good afternoon");
    assert.equal(greetingForHour(21), "Good evening");
});

test("greetingForHour truncates, clamps, and repairs bad hours to midnight", () => {
    assert.equal(greetingForHour(11.9), "Good morning");
    assert.equal(greetingForHour(12.5), "Good afternoon");
    assert.equal(greetingForHour(17.99), "Good afternoon");
    assert.equal(greetingForHour(-5), "Good morning", "clamped up into range");
    assert.equal(greetingForHour(24), "Good evening", "clamped down into range");
    assert.equal(greetingForHour(99), "Good evening");
    for (const bad of [NaN, Infinity, -Infinity, "9", null, undefined, {}, []]) {
        assert.equal(greetingForHour(bad), "Good morning", String(bad));
    }
});

test("greetingForHour inserts a sanitized name and omits blank ones", () => {
    assert.equal(greetingForHour(9, "Ada"), "Good morning, Ada");
    assert.equal(greetingForHour(9, "  Ada   Lovelace\n"), "Good morning, Ada Lovelace");
    assert.equal(greetingForHour(18, "Grace\u0007Hopper"), "Good evening, Grace Hopper");
    assert.equal(greetingForHour(12, ""), "Good afternoon");
    assert.equal(greetingForHour(12, "   "), "Good afternoon");
    assert.equal(greetingForHour(12), "Good afternoon");
    assert.equal(greetingForHour(12, 42), "Good afternoon", "a non-string name is ignored");
    assert.equal(greetingForHour(12, "x".repeat(100)), `Good afternoon, ${"x".repeat(40)}`);
});

test("formatClock 24h zero-pads and honors seconds", () => {
    const h24 = { hour12: false };
    assert.equal(formatClock({ hours: 0, minutes: 0 }, h24), "00:00");
    assert.equal(formatClock({ hours: 9, minutes: 5 }, h24), "09:05");
    assert.equal(formatClock({ hours: 23, minutes: 59 }, h24), "23:59");
    assert.equal(
        formatClock({ hours: 23, minutes: 59, seconds: 58 }, h24),
        "23:59",
        "seconds off by default"
    );
    assert.equal(
        formatClock({ hours: 23, minutes: 59, seconds: 58 }, { hour12: false, showSeconds: true }),
        "23:59:58"
    );
    assert.equal(
        formatClock({ hours: 0, minutes: 0, seconds: 7 }, { hour12: false, showSeconds: true }),
        "00:00:07"
    );
});

test("formatClock 12h handles midnight, noon, and the AM/PM edges", () => {
    const h12 = { hour12: true };
    assert.equal(formatClock({ hours: 0, minutes: 0 }, h12), "12:00 AM", "midnight");
    assert.equal(formatClock({ hours: 0, minutes: 30 }, h12), "12:30 AM");
    assert.equal(formatClock({ hours: 11, minutes: 59 }, h12), "11:59 AM");
    assert.equal(formatClock({ hours: 12, minutes: 0 }, h12), "12:00 PM", "noon");
    assert.equal(formatClock({ hours: 12, minutes: 30 }, h12), "12:30 PM");
    assert.equal(formatClock({ hours: 13, minutes: 5 }, h12), "1:05 PM");
    assert.equal(formatClock({ hours: 23, minutes: 59 }, h12), "11:59 PM");
    assert.equal(
        formatClock({ hours: 0, minutes: 0, seconds: 7 }, { hour12: true, showSeconds: true }),
        "12:00:07 AM"
    );
    assert.equal(
        formatClock({ hours: 12, minutes: 0, seconds: 7 }, { hour12: true, showSeconds: true }),
        "12:00:07 PM"
    );
});

test("formatClock defaults to 12h without seconds and repairs junk options", () => {
    assert.equal(formatClock({ hours: 13, minutes: 5, seconds: 9 }), "1:05 PM");
    assert.equal(formatClock({ hours: 13, minutes: 5 }, { showSeconds: true }), "1:05:00 PM");
    assert.equal(
        formatClock({ hours: 12, minutes: 0 }, { hour12: "yes", showSeconds: 1 }),
        "12:00 PM"
    );
    assert.equal(formatClock({ hours: 12, minutes: 0 }, null), "12:00 PM");
});

test("formatClock truncates/clamps parts and repairs junk components to 0", () => {
    assert.equal(
        formatClock(
            { hours: 9.9, minutes: 5.9, seconds: 3.9 },
            { hour12: false, showSeconds: true }
        ),
        "09:05:03"
    );
    assert.equal(
        formatClock({ hours: 24, minutes: 60, seconds: 99 }, { hour12: false, showSeconds: true }),
        "23:59:59"
    );
    assert.equal(
        formatClock({ hours: -1, minutes: -30, seconds: -7 }, { hour12: false, showSeconds: true }),
        "00:00:00"
    );
    for (const bad of [
        {},
        { hours: "x", minutes: NaN, seconds: Infinity },
        { hours: null, minutes: undefined },
        null,
        undefined,
        42
    ]) {
        assert.equal(
            formatClock(bad, { hour12: false, showSeconds: true }),
            "00:00:00",
            String(JSON.stringify(bad))
        );
        assert.equal(formatClock(bad), "12:00 AM", String(JSON.stringify(bad)));
    }
});

test("formatClock accepts a Date (and repairs an invalid one to midnight)", () => {
    const midnight = new Date(2026, 0, 2, 0, 5, 9);
    assert.equal(formatClock(midnight), "12:05 AM");
    assert.equal(formatClock(midnight, { showSeconds: true }), "12:05:09 AM");
    assert.equal(formatClock(new Date(2026, 0, 2, 12, 0, 0)), "12:00 PM");
    assert.equal(
        formatClock(new Date(2026, 0, 2, 23, 59, 58), { hour12: false, showSeconds: true }),
        "23:59:58"
    );
    assert.equal(formatClock(new Date(NaN)), "12:00 AM");
});

test("sanitizeQuickLinks canonicalizes urls, cleans titles, and falls back to the hostname", () => {
    const links = sanitizeQuickLinks(
        [
            { id: "a", title: "  My   Site ", url: "https://EXAMPLE.com/Path", evil: 1 },
            { id: "b", url: "https://www.example.com/path?q=1" },
            { id: "c", title: "   ", url: "http://sub.example.org:8080/x" },
            { id: "d", title: 42, url: "https://numeric.example.net/" }
        ],
        1000,
        "ql"
    );
    assert.deepEqual(links, [
        { id: "a", title: "My Site", url: "https://example.com/Path" },
        { id: "b", title: "www.example.com", url: "https://www.example.com/path?q=1" },
        { id: "c", title: "sub.example.org", url: "http://sub.example.org:8080/x" },
        { id: "d", title: "numeric.example.net", url: "https://numeric.example.net/" }
    ]);
    assert.equal(
        sanitizeQuickLinks([{ id: "t", title: "x".repeat(200), url: "https://t.example/" }])[0]
            .title.length,
        MAX_QUICK_LINK_TITLE_LENGTH
    );
    assert.equal(MAX_QUICK_LINK_TITLE_LENGTH, 120);
});

test("sanitizeQuickLinks drops credentialed/non-http(s)/relative urls and non-object entries", () => {
    const links = sanitizeQuickLinks([
        { id: "ok", title: "OK", url: "https://example.com/" },
        { id: "cred", title: "Creds", url: "https://user:pass@example.com/" },
        { id: "user", title: "User", url: "https://user@example.com/" },
        { id: "js", title: "JS", url: "javascript:alert(1)" },
        { id: "ftp", title: "FTP", url: "ftp://example.com/file" },
        { id: "rel", title: "Relative", url: "/local/path" },
        { id: "bare", title: "Bare host", url: "example.com" },
        { id: "missing", title: "No url" },
        { id: "num", title: "Number url", url: 42 },
        null,
        42,
        "https://string-entry.example/",
        ["array"]
    ]);
    assert.deepEqual(links, [{ id: "ok", title: "OK", url: "https://example.com/" }]);
    // A >4096-char url is dropped even when otherwise valid.
    assert.deepEqual(
        sanitizeQuickLinks([{ id: "big", url: `https://example.com/${"a".repeat(4100)}` }]),
        []
    );
});

test("sanitizeQuickLinks dedupes by canonical url, first wins", () => {
    const links = sanitizeQuickLinks([
        { id: "first", title: "First", url: "https://EXAMPLE.com/page" },
        { id: "dup-slash", title: "Dup", url: "https://example.com/page" },
        { id: "other", title: "Other", url: "https://example.com/other" },
        { id: "dup-root", title: "Root dup", url: "https://root.example" },
        { id: "root-slash", title: "Root slash", url: "https://root.example/" },
        { id: "http-dup", title: "HTTP differs", url: "http://example.com/page" }
    ]);
    assert.deepEqual(
        links.map((link) => link.id),
        ["first", "other", "dup-root", "http-dup"]
    );
    assert.equal(links[0].title, "First");
    assert.equal(links[2].url, "https://root.example/");
});

test("sanitizeQuickLinks caps at MAX_QUICK_LINKS in input order", () => {
    assert.equal(MAX_QUICK_LINKS, 12);
    const raw = Array.from({ length: 15 }, (_, i) => ({
        id: `q${i}`,
        title: `Tile ${i}`,
        url: `https://site${i}.example/`
    }));
    const links = sanitizeQuickLinks(raw);
    assert.equal(links.length, 12);
    assert.equal(links[0].id, "q0");
    assert.equal(links[11].id, "q11");
});

test("sanitizeQuickLinks keeps valid ids and generates deterministic ones from an injected source", () => {
    let n = 0;
    const generated = sanitizeQuickLinks(
        [
            { url: "https://one.example/" },
            { id: "has space", url: "https://two.example/" },
            { id: "kept", url: "https://three.example/" }
        ],
        1000,
        () => `gen${++n}`
    );
    assert.deepEqual(
        generated.map((link) => link.id),
        ["gen1", "gen2", "kept"]
    );

    // A string id is a prefix: <prefix>_1, <prefix>_2 per call.
    const prefixed = sanitizeQuickLinks(
        [{ url: "https://one.example/" }, { url: "https://two.example/" }],
        1000,
        "ql"
    );
    assert.deepEqual(
        prefixed.map((link) => link.id),
        ["ql_1", "ql_2"]
    );
    assert.deepEqual(
        sanitizeQuickLinks([{ url: "https://one.example/" }], 1000, "ql").map((link) => link.id),
        ["ql_1"],
        "the prefix counter restarts per call"
    );

    // A duplicate explicit id is replaced (the tile is kept), a bogus injected id is ignored.
    let m = 0;
    const deduped = sanitizeQuickLinks(
        [
            { id: "dup", url: "https://one.example/" },
            { id: "dup", url: "https://two.example/" },
            { id: "gen-dup-source", url: "https://three.example/" }
        ],
        1000,
        () => (m++ === 0 ? "gen1" : "has space")
    );
    assert.deepEqual(
        deduped.map((link) => link.id),
        ["dup", "gen1", "gen-dup-source"]
    );
    const fallback = deduped[1];
    assert.notEqual(fallback.id, "dup");
});

test("sanitizeQuickLinks without an injected id still produces unique valid ids", () => {
    const links = sanitizeQuickLinks([
        { url: "https://one.example/" },
        { url: "https://two.example/" }
    ]);
    assert.equal(links.length, 2);
    assert.notEqual(links[0].id, links[1].id);
    for (const link of links) {
        assert.equal(typeof link.id, "string");
        assert.ok(link.id.length > 0);
        assert.ok(!/\s/.test(link.id));
    }
});

test("sanitizeQuickLinks accepts JSON strings and wrapped lists, rejects bogus input, and does not mutate", () => {
    const entry = { id: "a", title: " A ", url: "https://EXAMPLE.com/x", evil: 1 };
    const [link] = sanitizeQuickLinks([entry]);
    assert.deepEqual(link, { id: "a", title: "A", url: "https://example.com/x" });
    assert.notEqual(link, entry);
    assert.equal(entry.title, " A ", "input entry is not mutated");
    assert.equal(entry.url, "https://EXAMPLE.com/x");

    assert.deepEqual(sanitizeQuickLinks('[{"id":"s","url":"https://example.com/"}]'), [
        { id: "s", title: "example.com", url: "https://example.com/" }
    ]);
    assert.deepEqual(
        sanitizeQuickLinks({ quickLinks: [{ id: "w", url: "https://example.com/" }] }),
        [{ id: "w", title: "example.com", url: "https://example.com/" }]
    );
    assert.deepEqual(
        sanitizeQuickLinks('{"quickLinks":[{"id":"w","url":"https://example.com/"}]}'),
        [{ id: "w", title: "example.com", url: "https://example.com/" }]
    );
    for (const raw of [
        null,
        undefined,
        42,
        "not json",
        {},
        { links: [] },
        { quickLinks: "nope" }
    ]) {
        assert.deepEqual(sanitizeQuickLinks(raw), [], String(raw));
    }
});

test("parseQuickLinks delegates to sanitizeQuickLinks (now/id included)", () => {
    const raw = [{ url: "https://one.example/" }, { id: "b", url: "https://two.example/" }];
    assert.deepEqual(parseQuickLinks(raw, 1000, "ql"), sanitizeQuickLinks(raw, 1000, "ql"));
    assert.deepEqual(
        parseQuickLinks(raw, 1000, "ql").map((link) => link.id),
        ["ql_1", "b"]
    );
});

test("serializeQuickLinks/parseQuickLinks roundtrip is sanitized, order-preserving, and stable", () => {
    const links = parseQuickLinks(
        [
            { id: "a", title: "  Alpha Site ", url: "https://EXAMPLE.com/a?x=1", evil: 1 },
            { url: "https://www.example.org/path" }
        ],
        1000,
        "ql"
    );
    assert.deepEqual(links, [
        { id: "a", title: "Alpha Site", url: "https://example.com/a?x=1" },
        { id: "ql_1", title: "www.example.org", url: "https://www.example.org/path" }
    ]);
    const text = serializeQuickLinks(links);
    assert.equal(typeof text, "string");
    assert.deepEqual(parseQuickLinks(text), links);
    assert.equal(
        serializeQuickLinks(parseQuickLinks(text)),
        text,
        "re-serializing a parsed roundtrip is stable"
    );
    assert.equal(serializeQuickLinks([]), "[]");
    assert.deepEqual(parseQuickLinks("[]"), []);

    // Serializing sanitizes first, so storage never holds unsanitized data.
    assert.deepEqual(
        parseQuickLinks(
            serializeQuickLinks([
                { id: "x", title: "", url: "https://EXAMPLE.com/", evil: 1 },
                { id: "y", title: "Creds", url: "https://user:pass@example.com/" }
            ])
        ),
        [{ id: "x", title: "example.com", url: "https://example.com/" }]
    );
});
