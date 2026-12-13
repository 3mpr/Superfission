import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
    buildOpml,
    mergeFeedItems,
    parseFeed,
    parseFeedReadState,
    parseOpml,
    parseSubscriptions,
    serializeFeedReadState,
    serializeSubscriptions,
    stripFeedHtml
} from "./feedReader.ts";

test("RSS channel metadata, guid, CDATA, decimal and named entities", () => {
    const result = parseFeed(`<?xml version="1.0"?>
        <rss version="2.0"><channel>
          <title>News &amp; &lt;Views&gt;</title><link>https://news.test/</link>
          <!-- <item><title>ignored</title></item> -->
          <item><title><![CDATA[Today & tomorrow]]></title>
            <guid isPermaLink='false'> a &amp; b </guid>
            <link>https://news.test/p?a=2&amp;b=3</link>
            <description><![CDATA[<p>Some <em>news</em> &#39;A&#39; &#8212; &quot;B&quot;</p>
               <script>const end = '</item>'</script><style>p {color:red}</style>]]></description>
            <pubDate>Wed, 02 Oct 2002 13:00:00 GMT</pubDate>
            <author>Editor</author></item>
        </channel></rss>`);
    assert.deepEqual(result, {
        title: "News & <Views>",
        siteUrl: "https://news.test/",
        items: [
            {
                id: "a & b",
                title: "Today & tomorrow",
                link: "https://news.test/p?a=2&b=3",
                summary: `Some news 'A' — "B"`,
                publishedAt: Date.UTC(2002, 9, 2, 13),
                author: "Editor"
            }
        ]
    });
});

test("namespaced Atom chooses alternate links, published over updated, and author name", () => {
    const result = parseFeed(`<a:feed xmlns:a="http://www.w3.org/2005/Atom">
        <a:title>Notebook</a:title><a:link rel='self' href='https://a.test/feed'/>
        <a:link href = "https://a.test/" rel = 'alternate'/>
        <a:entry><a:id>tag:a.test,2025:one</a:id>
        <a:title type="html">&lt;b&gt;One&lt;/b&gt;</a:title>
        <a:author><a:name>Alex &amp; Jo</a:name><a:email>test@a.test</a:email></a:author>
        <a:link rel="enclosure" href="https://a.test/video"/>
        <a:link title='a > b' href  =  'https://a.test/page?x=1&amp;y=2' />
        <a:updated>2026-01-01</a:updated><a:published>2025-01-01</a:published>
        <a:summary type="html">&lt;p&gt;Hello &amp;amp; welcome&lt;/p&gt;</a:summary></a:entry>
        <a:entry><a:title>Two</a:title><a:updated>2025-03-04T00:00:00Z</a:updated>
        <a:content type="xhtml"><div><p>First</p><p>Second</p></div></a:content></a:entry>
        </a:feed>`);
    assert.equal(result.title, "Notebook");
    assert.equal(result.siteUrl, "https://a.test/");
    assert.deepEqual(result.items[0], {
        id: "tag:a.test,2025:one",
        title: "One",
        author: "Alex & Jo",
        link: "https://a.test/page?x=1&y=2",
        publishedAt: Date.UTC(2025, 0, 1),
        summary: "Hello & welcome"
    });
    assert.equal(result.items[1].summary, "First Second");
    assert.equal(result.items[1].publishedAt, Date.UTC(2025, 2, 4));
});

test("RDF items outside channel, Dublin Core fields, content:encoded and link id", () => {
    const result =
        parseFeed(`<rdf:RDF xmlns:rdf='urn:rdf' xmlns:dc='urn:dc' xmlns:content='urn:content'>
        <channel><title>Journal</title></channel>
        <item><title>First</title><link>https://example.com/1</link>
        <dc:creator>Ada</dc:creator><dc:date>2023-11-01</dc:date>
        <content:encoded><![CDATA[<strong>Hello!</strong>]]></content:encoded></item></rdf:RDF>`);
    assert.deepEqual(result, {
        title: "Journal",
        items: [
            {
                id: "https://example.com/1",
                title: "First",
                link: "https://example.com/1",
                author: "Ada",
                publishedAt: Date.UTC(2023, 10, 1),
                summary: "Hello!"
            }
        ]
    });
});

test("missing metadata stays missing, bad dates become zero, fallback ids are stable", () => {
    const xml = `<channel><item><title>A</title><pubDate>invalid</pubDate><link>javascript:void(0)</link></item>
        <item><title>A</title><pubDate>2000-01-01</pubDate></item><item><title>B</title></item></channel>`;
    const result = parseFeed(xml);
    assert.equal(result.title, "");
    assert.equal(result.siteUrl, undefined);
    assert.equal(result.items[0].publishedAt, 0);
    assert.equal(result.items[0].link, "");
    assert.ok(result.items.every((i) => i.id));
    assert.equal(new Set(result.items.map((i) => i.id)).size, 3);
    assert.deepEqual(result, parseFeed(xml));
});

test("malformed, nested too deeply, unrelated and non-string inputs return empty feeds", () => {
    for (const raw of [
        null,
        9,
        undefined,
        [],
        {},
        Symbol(),
        "",
        "junk",
        "<html><title>Hello</title></html>",
        "<feed><title>broken</feed>",
        "<feed><title><![CDATA[broken",
        "<rss><channel>",
        "<feed><link href='unfinished></feed>",
        `<feed>${"<x>".repeat(10000)}</feed>`,
        "<!DOCTYPE feed><feed><title>Unknown</title></feed>"
    ]) {
        assert.deepEqual(parseFeed(raw), { title: "", items: [] });
    }
});

test("feed caps UTF-8 bytes, item count, title, summary and link", () => {
    const feed = `<feed><title>Example</title><entry><title>${"t".repeat(301)}</title>
        <summary>${"s".repeat(2100)}</summary><link href="https://test.net/${"a".repeat(2048)}"/></entry>
        ${"<entry><title>Item</title></entry>".repeat(201)}</feed>`;
    const { items } = parseFeed(feed);
    assert.equal(items.length, 200);
    assert.equal(items[0].title.length, 300);
    assert.equal(items[0].summary.length, 2000);
    assert.equal(items[0].link, "");
    const full = feed.padEnd(500 * 1024);
    assert.equal(parseFeed(full).title, "Example");
    assert.deepEqual(parseFeed(`${full} `), { title: "", items: [] });
    assert.deepEqual(parseFeed(feed + "é".repeat(260000)), { title: "", items: [] });
});

test("stripFeedHtml removes scripts and styles before flattening text and decoding entities", () => {
    assert.equal(
        stripFeedHtml(`<STYLE>hidden</STYLE><p data-a='a > b'>Hi&nbsp; &amp; &#x1F44B;</p>
        <ScRiPt src="x">if (a < b) foo()</script> &lt;3 <br/>there`),
        "Hi & 👋 <3 there"
    );
    assert.equal(stripFeedHtml("Keep <script>unfinished"), "Keep");
    assert.equal(stripFeedHtml("x".repeat(2001)).length, 2000);
    assert.equal(stripFeedHtml({}), "");
});

test("subscriptions dedupe canonical URLs, repair ids and fall back to the hostname", () => {
    const subscriptions = [
        null,
        {},
        { url: "not a URL" },
        { url: "file:///tmp/file" },
        { url: "https://user:password@example.test/" },
        { url: "javascript:alert(1)" },
        {
            url: "HTTPS://EXAMPLE.TEST:443",
            id: "first",
            title: "  ",
            addedAt: -10,
            folder: " Notes  &   news "
        },
        { url: "https://example.test/", title: "Duplicate" },
        {
            url: "http://example.test/blog",
            id: "first",
            title: " Blog ",
            addedAt: 123,
            extra: true
        },
        { url: "https://example.test/index", id: "__proto__" }
    ];
    const parsed = parseSubscriptions(JSON.stringify({ subscriptions }));
    assert.equal(parsed.length, 3);
    assert.deepEqual(parsed[0], {
        url: "https://example.test/",
        id: "first",
        title: "example.test",
        addedAt: 0,
        folder: "Notes & news"
    });
    assert.equal(parsed[1].addedAt, 123);
    assert.equal(parsed[1].title, "Blog");
    assert.ok(!("extra" in parsed[1]));
    assert.equal(new Set(parsed.map((s) => s.id)).size, 3);
    assert.notEqual(parsed[2].id, "__proto__");
    assert.deepEqual(JSON.parse(serializeSubscriptions(subscriptions)), parsed);
    assert.deepEqual(parseSubscriptions(serializeSubscriptions(parsed)), parsed);
    assert.deepEqual(parseSubscriptions("{"), []);
    assert.equal(
        parseSubscriptions(
            Array.from({ length: 210 }, (_, i) => ({ url: `https://example.test/${i}` }))
        ).length,
        200
    );
});

test("read state sanitizes feed keys, deduplicates each list and caps feeds and item ids", () => {
    const input = JSON.parse(
        '{"__proto__":{"read":["x"]},"bad key":{},"f":{"read":[null,"a"," a ","",2,"b"],"starred":["a","a"]},"g":{"read":42},"x":null}'
    );
    const clean = { f: { read: ["a", "b"], starred: ["a"] }, g: { read: [], starred: [] } };
    assert.deepEqual(parseFeedReadState(input), clean);
    assert.deepEqual(parseFeedReadState(serializeFeedReadState(input)), clean);
    assert.deepEqual(parseFeedReadState("invalid"), {});
    const ids = Array.from({ length: 350 }, (_, i) => `item${i}`);
    const state = parseFeedReadState(
        Object.fromEntries(ids.map((id) => [id, { read: ids, starred: ids }]))
    );
    assert.equal(Object.keys(state).length, 200);
    assert.equal(state.item0.read.length, 300);
    assert.equal(state.item0.starred.length, 300);
});

function item(id, publishedAt, title = id) {
    return { id, publishedAt, title, link: "", summary: "" };
}

test("merge keeps newest metadata, stable ties and flags scoped to the selected feed", () => {
    const existing = [item("a", 1), item("b", 5), item("c", 5), item("d", 3)];
    const incoming = [
        item("a", 7),
        item("b", 5, "Updated"),
        item("e", 5),
        item("d", 2),
        item("e", 1)
    ];
    const state = {
        f: { read: ["a", "c"], starred: ["c", "e"] },
        g: { read: ["e"], starred: ["a"] }
    };
    const before = structuredClone([existing, incoming, state]);
    const merged = mergeFeedItems(existing, incoming, state, "f");
    assert.deepEqual(
        merged.map(({ id, publishedAt, read, starred }) => [id, publishedAt, read, starred]),
        [
            ["a", 7, true, false],
            ["b", 5, false, false],
            ["c", 5, true, true],
            ["e", 5, false, true],
            ["d", 3, false, false]
        ]
    );
    assert.equal(merged[1].title, "Updated");
    assert.deepEqual([existing, incoming, state], before);
    assert.ok(mergeFeedItems(merged, [], {}, "f").every((i) => !i.read && !i.starred));
});

test("merge caps after dedupe and sorting", () => {
    const incoming = Array.from({ length: 350 }, (_, i) => item(`item${i}`, i));
    const merged = mergeFeedItems(incoming, incoming, {}, "f");
    assert.equal(merged.length, 300);
    assert.equal(merged[0].publishedAt, 349);
    assert.equal(merged.at(-1).publishedAt, 50);
});

test("OPML flattens nested outlines to the immediate folder and repairs imports", () => {
    const subs = parseOpml(`<opml version='2.0'><body><outline text="Outer">
        <outline title = 'Inner &amp; friends' text='ignored'>
        <outline text='One' xmlUrl = 'https://A.test' />
        <outline xmlUrl='https://a.test/'/><outline xmlUrl='ftp://invalid.test'/>
        </outline><outline xmlUrl="https://b.test/"/></outline>
        <outline type='rss' xmlUrl='https://c.test/' title='Three'></outline></body></opml>`);
    assert.deepEqual(
        subs.map(({ title, folder }) => [title, folder]),
        [
            ["One", "Inner & friends"],
            ["b.test", "Outer"],
            ["Three", undefined]
        ]
    );
    assert.deepEqual(parseOpml("<opml><body>oops"), []);
    assert.deepEqual(parseOpml(null), []);
});

test("OPML roundtrip preserves escaped names, query strings, folder order and well-formed XML", () => {
    const folder = `R&D's <team> "weekly"`;
    const subs = parseSubscriptions([
        { url: "https://example.com/?a=1&b=2", title: `Bob's <news> & "views" 📚`, folder },
        { url: "https://example.com/2", title: "Literally &amp;" },
        { url: "https://example.com/3", title: "Bad\u0000control\ud800", folder }
    ]);
    const xml = buildOpml(subs);
    assert.match(xml, /a=1&amp;b=2/);
    assert.match(xml, /Bob&apos;s &lt;news&gt; &amp; &quot;views&quot;/);
    const dom = new JSDOM(xml, { contentType: "application/xml" });
    assert.equal(dom.window.document.querySelectorAll("outline[xmlUrl]").length, 3);
    dom.window.close();
    assert.deepEqual(parseOpml(xml), subs);
    assert.deepEqual(parseOpml(buildOpml([])), []);
});
