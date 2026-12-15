import assert from "node:assert/strict";
import test from "node:test";
import { bookmarkFolder, cleanShareUrl, decodeFrameLocation, readBrowserData, readingPages, resolveAddress, sanitizeBookmarkFolder, savedPages, webUrl } from "./browserData.ts";

test("Duck.ai chat URLs omit outer controller metadata without losing form fields or fragments", () => {
    const target = "https://duck.ai/chat?ia=chat&duckai=1&%24io=site";
    const location = new URL(`https://proxy.example/frame/${encodeURIComponent(target)}?%24rfp=origin&%24io=https%3A%2F%2Fduck.ai`);
    assert.equal(decodeFrameLocation(location, "/frame/", decodeURIComponent), target);
    location.search += "&q=hello+%2B%20world&flag&x=1&x=2&$tf=tab";
    location.hash = encodeURIComponent("thread/2");
    assert.equal(decodeFrameLocation(location, "/frame/", decodeURIComponent), `${target}&q=hello+%2B%20world&flag&x=1&x=2#thread/2`);
});

test("a native GET replaces stale action fields in the displayed address", () => {
    const action = `https://proxy.test/frame/${encodeURIComponent("https://forms.test/search?old=1")}`;
    assert.equal(decodeFrameLocation(new URL(action + "?q=test&x=1&x=2"), "/frame/", decodeURIComponent), "https://forms.test/search?q=test&x=1&x=2");
    assert.equal(decodeFrameLocation(new URL(action + "?"), "/frame/", decodeURIComponent), "https://forms.test/search");
    assert.equal(decodeFrameLocation(new URL(action), "/frame/", decodeURIComponent), "https://forms.test/search?old=1");
});

test("clean share links preserve functional parameter bytes, duplicates and fragments", () => {
    assert.equal(cleanShareUrl("https://shop.example/item?id=42&UTM_medium=email&q=a%20b&id=23&%66bclid=abc&flag&ref=a+b#reviews?gclid=x"),
        "https://shop.example/item?id=42&q=a%20b&id=23&flag&ref=a+b#reviews?gclid=x");
    assert.equal(cleanShareUrl("http://example.org/?gclid=123&utm_source=mail#intro"), "http://example.org/#intro");
    assert.equal(cleanShareUrl("https://example.org/?%zz=1&msclkid=z"), "https://example.org/?%zz=1");
    for (const url of ["https://example.org/#?utm_source=a", "https://example.org/?id=42", "https://example.org/?gclid=x&X-Amz-Signature=xx",
        "https://example.org/?sig=s&utm_source=x", "https://user@example.org/?gclid=x", "sf://settings?gclid=x", null]) {
        assert.equal(cleanShareUrl(url), null);
    }
});

test("addresses default to HTTPS and searches are encoded", () => {
    const template = "https://duckduckgo.com/?q=%s";
    assert.equal(resolveAddress(" example.com/path ", template), "https://example.com/path");
    assert.equal(resolveAddress("localhost:8080", template), "https://localhost:8080/");
    assert.equal(resolveAddress("http://example.com", template), "http://example.com/");
    assert.equal(resolveAddress("cats & dogs", template), "https://duckduckgo.com/?q=cats%20%26%20dogs");
    assert.equal(resolveAddress("site:example.com", template), "https://duckduckgo.com/?q=site%3Aexample.com");
    for (const value of ["", "javascript:alert(1)", "data:text/html,hello", "file:///etc/passwd", "ftp://example.com", "https://u:p@example.com"]) {
        assert.throws(() => resolveAddress(value, template));
    }
});

test("saved pages are bounded, deduplicated, and cannot contain executable URLs", () => {
    assert.equal(webUrl("javascript:alert(1)"), null);
    assert.deepEqual(savedPages([
        { url: "https://example.com", title: "Example", visitedAt: 1 },
        { url: "https://example.com/", title: "Duplicate" },
        { url: "data:text/html,test" },
        { url: "https://two.example", title: "x".repeat(300), visitedAt: Infinity },
        { url: "https://three.example" },
    ], 2), [
        { url: "https://example.com/", title: "Example", visitedAt: 1 },
        { url: "https://two.example/", title: "x".repeat(200), visitedAt: 0 },
    ]);
});

test("bookmark folders sanitize, canonicalize specials, and omit the bar", () => {
    assert.equal(sanitizeBookmarkFolder("  Research\t2026 "), "Research 2026");
    assert.equal(sanitizeBookmarkFolder("bookmarks BAR"), "Bookmarks bar");
    assert.equal(sanitizeBookmarkFolder("other bookmarks"), "Other bookmarks");
    assert.equal(sanitizeBookmarkFolder("   "), undefined);
    assert.equal(sanitizeBookmarkFolder(42), undefined);
    assert.equal(sanitizeBookmarkFolder("x".repeat(100)).length, 64);
    const pages = savedPages([
        { url: "https://a.example/", title: "A", visitedAt: 1, folder: "Work" },
        { url: "https://b.example/", title: "B", visitedAt: 1 },
        { url: "https://c.example/", title: "C", visitedAt: 1, folder: "Bookmarks bar" },
        { url: "https://d.example/", title: "D", visitedAt: 1, folder: "Other bookmarks" },
    ], 10, true);
    assert.equal(pages[0].folder, "Work");
    assert.equal("folder" in pages[1], false, "legacy entries stay folderless (bar)");
    assert.equal("folder" in pages[2], false, "explicit bar is omitted");
    assert.equal(pages[3].folder, "Other bookmarks");
    assert.equal(bookmarkFolder(pages[1]), "Bookmarks bar");
    const stripped = savedPages([{ url: "https://a.example/", title: "A", visitedAt: 1, folder: "Work" }], 10);
    assert.equal("folder" in stripped[0], false, "history/session paths strip folders");
    const data = readBrowserData(JSON.stringify({
        version: 1, saveVisits: true,
        bookmarks: [{ url: "https://a.example/", title: "A", visitedAt: 1, folder: "Work" }],
        history: [{ url: "https://a.example/", title: "A", visitedAt: 1, folder: "Work" }],
        session: [],
    }));
    assert.equal(data.bookmarks[0].folder, "Work");
    assert.equal("folder" in data.history[0], false);
});

test("reading pages sanitize like saved pages and keep only literal read flags", () => {
    const pages = readingPages([
        { url: "https://a.example/", title: "A", visitedAt: 5, read: true, folder: "Work" },
        { url: "https://a.example", title: "Dup", read: false },
        { url: "https://b.example/", title: "B", read: 1 },
        { url: "javascript:alert(1)", read: true },
        { url: "https://c.example/", title: "C", read: "yes" },
    ]);
    assert.equal(pages.length, 3);
    assert.deepEqual(pages[0], { url: "https://a.example/", title: "A", visitedAt: 5, read: true });
    assert.equal("folder" in pages[0], false, "folders are stripped from reading entries");
    assert.equal(pages[1].read, false, "truthy non-boolean read flags do not count");
    assert.equal(pages[2].read, false);
    assert.deepEqual(readingPages("nope"), []);
    assert.deepEqual(readingPages(null), []);
    assert.equal(readingPages([
        { url: "https://a.example/", read: true },
        { url: "https://b.example/", read: true },
    ], 1).length, 1, "limit respected");
});

test("session entries preserve whitelisted restore metadata only", () => {
    const data = readBrowserData(JSON.stringify({
        version: 1, saveVisits: true, bookmarks: [], history: [],
        session: [
            { url: "https://a.example/", title: "A", visitedAt: 1, pinned: true, groupColor: "cyan", groupName: " Work ", zoom: 999, active: true, collapsed: true, evil: "<x>" },
            { url: "https://b.example/", title: "B", visitedAt: 1, groupColor: "plaid", zoom: "loud", discarded: 1 },
        ],
    }));
    assert.deepEqual(data.session[0], {
        url: "https://a.example/", title: "A", visitedAt: 1,
        pinned: true, groupColor: "cyan", groupName: "Work", zoom: 200, active: true, collapsed: true,
    });
    assert.deepEqual(data.session[1], { url: "https://b.example/", title: "B", visitedAt: 1 });
    const history = readBrowserData(JSON.stringify({
        version: 1, saveVisits: true, bookmarks: [],
        history: [{ url: "https://a.example/", title: "A", visitedAt: 1, pinned: true, groupColor: "cyan" }],
        session: [],
    }));
    assert.equal("pinned" in history.history[0], false, "history strips session metadata");
    assert.equal("groupColor" in history.history[0], false);
});

test("visit persistence is opt-in and malformed/unknown formats are ignored", () => {
    for (const raw of ["bad JSON", "null", '{"version":2}']) {
        assert.deepEqual(readBrowserData(raw), { version: 1, saveVisits: false, bookmarks: [], history: [], session: [] });
    }
    const page = { url: "https://example.com/", title: "Example", visitedAt: 1 };
    const raw = { version: 1, bookmarks: [page], history: [page], session: [page] };
    assert.deepEqual(readBrowserData(JSON.stringify(raw)).history, []);
    assert.deepEqual(readBrowserData(JSON.stringify(raw)).session, []);
    assert.deepEqual(readBrowserData(JSON.stringify(raw)).bookmarks, [page]);
    assert.deepEqual(readBrowserData(JSON.stringify({ ...raw, saveVisits: true })).session, [page]);
});
