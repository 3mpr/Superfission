import assert from "node:assert/strict";
import test from "node:test";
import { isRetryableTransportError, wrapTransportWithFallback } from "./transportFallback.ts";

function fakeTransport(name, failWith, calls = [], response = { body: name, status: 200 }) {
    return {
        ready: true,
        async init() {},
        async request(remote, method, body, headers) {
            calls.push({ transport: name, url: String(remote), method, body, headers });
            if (failWith) throw failWith;
            return response;
        },
        connect(url, protocols, headers, onopen, onmessage, onclose, onerror) {
            calls.push({ transport: name, connect: String(url) });
            queueMicrotask(() => {
                if (failWith) onerror(String(failWith?.message ?? failWith));
                else onopen("", "");
            });
            return [() => {}, () => {}];
        },
    };
}

const url = (host) => new URL(`https://${host}/asset.js`);
const emptyReply = new TypeError("Request failed with error code 52: Server returned nothing (no headers, no data)");

test("isRetryableTransportError classifies TLS/connect failures", () => {
    assert.equal(isRetryableTransportError(new Error("Request failed with error code 35: SSL connect error")), true);
    assert.equal(isRetryableTransportError(new Error("handshake failure")), true);
    assert.equal(isRetryableTransportError(Object.assign(new Error("x"), { code: 35 })), true);
    assert.equal(isRetryableTransportError(new DOMException("Connection closed", "AbortError")), false);
    assert.equal(isRetryableTransportError(new Error("HTTP 404")), false);
    assert.equal(isRetryableTransportError(new Error("Invalid URL")), false);
    assert.equal(isRetryableTransportError(null), false);
});

test("recognizes transient libcurl codes in TypeError messages without a code property", () => {
    for (const code of [7, 16, 52, 55, 56, 92]) {
        assert.equal(isRetryableTransportError(new TypeError(`Request failed with error code ${code}: failed`)), true);
    }
    assert.equal(isRetryableTransportError(new TypeError("Request failed with error code 520: failed")), false);
});

for (const [site, href, range] of [
    ["Discord", "https://discord.com/assets/71482.9af28db1.js"],
    ["TikTok", "https://v16-webapp-prime.tiktokcdn.com/video/tos/clip.mp4?mime_type=video_mp4&x=1", "bytes=1024-1027"],
    ["Instagram", "https://scontent.cdninstagram.com/o1/v/t16/reel.mp4?efg=a%2Bb&oh=1", "bytes=1024-1027"],
]) {
    test(`${site} download preserves the URL, range and bytes after a libcurl empty reply`, async () => {
        const calls = [];
        const bytes = range
            ? Uint8Array.of(0, 255, 7, 128)
            : new TextEncoder().encode("window.webpackChunkdiscord_app = [];");
        const response = {
            status: range ? 206 : 200,
            headers: range ? [["Content-Range", "bytes 1024-1027/4096"]] : [["Content-Type", "application/javascript"]],
            body: new Response(bytes).body,
        };
        const transport = wrapTransportWithFallback(
            fakeTransport("libcurl", emptyReply, calls),
            () => fakeTransport("epoxy", null, calls, response),
        );
        const result = await transport.request(new URL(href), "GET", null, range ? [["Range", range]] : []);
        assert.deepEqual(calls.map((c) => c.transport), ["libcurl", "epoxy"]);
        for (const call of calls) {
            assert.equal(call.url, href);
            assert.equal(call.method, "GET");
            assert.equal(call.body, null);
            assert.deepEqual(call.headers, range ? [["Range", range]] : []);
        }
        assert.equal(result.status, range ? 206 : 200);
        if (range) assert.deepEqual(result.headers, [["Content-Range", "bytes 1024-1027/4096"]]);
        assert.deepEqual(new Uint8Array(await new Response(result.body).arrayBuffer()), bytes);
    });
}

test("returns HTTP errors directly and does not learn a host preference from a fallback 403", async () => {
    const calls = [];
    const forbidden = { status: 403, body: "Forbidden" };
    const primary = fakeTransport("primary", emptyReply, calls);
    const transport = wrapTransportWithFallback(primary, () => fakeTransport("fallback", null, calls, forbidden));
    const remote = url("media.example");
    assert.equal(await transport.request(remote, "HEAD", null, []), forbidden);
    primary.request = fakeTransport("primary", null, calls, forbidden).request;
    assert.equal(await transport.request(remote, "HEAD", null, []), forbidden);
    assert.deepEqual(calls.map((c) => c.transport), ["primary", "fallback", "primary"]);
});

test("an abort during fallback initialization prevents the retry", async () => {
    const calls = [];
    const controller = new AbortController();
    const fallback = fakeTransport("fallback", null, calls);
    fallback.init = async () => controller.abort();
    const transport = wrapTransportWithFallback(fakeTransport("primary", emptyReply, calls), () => fallback);
    await assert.rejects(transport.request(url("media.example"), "GET", null, [], controller.signal), { name: "AbortError" });
    assert.deepEqual(calls.map((c) => c.transport), ["primary"]);
});

test("a failed fallback initialization is discarded so a later download can recover", async () => {
    const calls = [];
    let factories = 0;
    const transport = wrapTransportWithFallback(fakeTransport("primary", emptyReply, calls), () => {
        const fallback = fakeTransport("fallback", null, calls);
        factories += 1;
        if (factories === 1) fallback.init = async () => { throw new Error("init failed"); };
        return fallback;
    });
    const download = () => transport.request(url("media.example"), "GET", null, []);
    await assert.rejects(download(), /init failed/);
    assert.equal((await download()).body, "fallback");
    assert.equal(factories, 2);
    assert.deepEqual(calls.map((c) => c.transport), ["primary", "primary", "fallback"]);
});

test("falls back to the other transport on SSL errors and learns per-host preference", async () => {
    const calls = [];
    const primary = fakeTransport("primary", new Error("Request failed with error code 35: SSL connect error"), calls);
    const fallback = fakeTransport("fallback", null, calls);
    let factoryCalls = 0;
    const transport = wrapTransportWithFallback(primary, async () => {
        factoryCalls += 1;
        return fallback;
    });

    const first = await transport.request(url("www.google.com"), "GET", null, [], undefined);
    assert.equal(first.body, "fallback");
    assert.deepEqual(calls.map((c) => c.transport), ["primary", "fallback"]);
    assert.equal(factoryCalls, 1, "fallback created lazily once");

    calls.length = 0;
    const second = await transport.request(url("www.google.com"), "GET", null, [], undefined);
    assert.equal(second.body, "fallback");
    assert.deepEqual(calls.map((c) => c.transport), ["fallback"], "learned host goes to the winner first");

    calls.length = 0;
    await transport.request(url("example.com"), "GET", null, [], undefined).catch(() => {});
    assert.deepEqual(calls.map((c) => c.transport), ["primary", "fallback"], "other hosts still try primary first");
});

test("concurrent cold-start requests share the primary transport initialization", async () => {
    let initialized = 0;
    let completeInitialization;
    const primary = {
        ...fakeTransport("primary"),
        ready: false,
        init() {
            initialized += 1;
            return new Promise((resolve) => {
                // The real Libcurl transport exposes one assignable `onload`
                // callback. Concurrent init calls overwrite one another.
                completeInitialization = () => {
                    primary.ready = true;
                    resolve();
                };
            });
        },
    };
    const transport = wrapTransportWithFallback(primary, () => fakeTransport("fallback"));
    const requests = Array.from({ length: 8 }, () => transport.init());
    await Promise.resolve();
    assert.equal(initialized, 1, "only one underlying initializer may own its callback");
    completeInitialization();
    await Promise.all(requests);
    assert.equal(transport.ready, true);
});

test("Duck suggestions and chat start on Epoxy and never replay a sent prompt", async () => {
    const calls = [];
    const curl = fakeTransport("libcurl", null, calls);
    const epoxy = fakeTransport("epoxy", null, calls);
    const transport = wrapTransportWithFallback(curl, () => epoxy, { primaryType: "libcurl" });
    const suggestions = new URL("https://duckduckgo.com/ac/?q=wifi&type=list");
    const chat = new URL("https://duck.ai/duckchat/v1/chat");
    await transport.request(suggestions, "GET", undefined, []);
    await transport.request(url("duckduckgo.com.example"), "GET", null, []);
    epoxy.request = fakeTransport("epoxy", new Error("TLS connect error"), calls).request;
    await assert.rejects(transport.request(chat, "POST", "test", []), /TLS connect error/);
    assert.deepEqual(calls.map(c => c.transport), ["epoxy", "libcurl", "epoxy"]);
    assert.equal(calls[0].url, suggestions.href);
    assert.equal(calls[2].body, "test");
    await transport.request(suggestions, "GET", null, []);
    await transport.request(suggestions, "GET", null, []);
    assert.deepEqual(calls.slice(3).map(c => c.transport), ["epoxy", "libcurl", "libcurl"]);
});

test("Duck chat can still send once when the optional transport cannot load", async () => {
    const calls = [];
    const transport = wrapTransportWithFallback(fakeTransport("libcurl", null, calls), () => {
        throw new Error("module unavailable");
    }, { primaryType: "libcurl" });
    await transport.request(new URL("https://duck.ai/duckchat/v1/chat"), "POST", "test", []);
    assert.deepEqual(calls.map(c => c.transport), ["libcurl"]);
});

test("does not retry non-retryable errors, mutations, requests with bodies, or aborts", async () => {
    const calls = [];
    const primary = fakeTransport("primary", new Error("HTTP 500 from origin"), calls);
    const fallback = fakeTransport("fallback", null, calls);
    const transport = wrapTransportWithFallback(primary, async () => fallback);
    await assert.rejects(() => transport.request(url("a.example"), "GET", null, [], undefined), /HTTP 500/);
    assert.deepEqual(calls.map((c) => c.transport), ["primary"]);

    const sslCalls = [];
    const sslTransport = wrapTransportWithFallback(
        fakeTransport("primary", new Error("code 35: SSL connect error"), sslCalls),
        async () => fakeTransport("fallback", null, sslCalls),
    );
    for (const [method, body] of [
        ["POST", null], ["PUT", "data"], ["PATCH", new Uint8Array(2)], ["DELETE", null],
        ["POST", new ReadableStream()], ["GET", ""], ["HEAD", new ArrayBuffer(0)],
    ]) {
        await assert.rejects(sslTransport.request(url("a.example"), method, body, []), /code 35/);
    }
    assert.ok(sslCalls.every((call) => call.transport === "primary"));

    const abort = new DOMException("Connection closed", "AbortError");
    const aborted = wrapTransportWithFallback(fakeTransport("primary", abort), () => fallback, { isRetryable: () => true });
    await assert.rejects(aborted.request(url("a.example"), "GET", null, []), abort);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(() => sslTransport.request(url("a.example"), "GET", null, [], controller.signal));
});

test("websocket upgrade failure before open lazily creates the fallback transport", async () => {
    const calls = [];
    const primary = fakeTransport("primary", new Error("code 35: SSL connect error"), calls);
    const fallback = fakeTransport("fallback", null, calls);
    let factoryCalls = 0;
    const transport = wrapTransportWithFallback(primary, async () => {
        factoryCalls += 1;
        return fallback;
    });

    const opened = await new Promise((resolve) => {
        transport.connect(
            new URL("wss://socket.example/ws"),
            [],
            [],
            () => resolve(true),
            () => {},
            () => resolve(false),
            () => resolve(false),
        );
    });
    assert.equal(opened, true);
    assert.equal(factoryCalls, 1, "fallback created on demand, without HTTP warm-up");
    assert.deepEqual(calls.map((c) => c.transport), ["primary", "fallback"]);
});

test("websocket upgrade failure before open retries via an instantiated fallback", async () => {
    const calls = [];
    const primary = fakeTransport("primary", new Error("code 35: SSL connect error"), calls);
    const fallback = fakeTransport("fallback", null, calls);
    const transport = wrapTransportWithFallback(primary, async () => fallback);
    // Instantiate the fallback through an HTTP request first.
    await transport.request(url("warm.example"), "GET", null, [], undefined);
    calls.length = 0;

    const opened = await new Promise((resolve) => {
        transport.connect(
            new URL("wss://socket.example/ws"),
            [],
            [],
            () => resolve(true),
            () => {},
            () => resolve(false),
            () => resolve(false),
        );
    });
    assert.equal(opened, true);
    assert.deepEqual(calls.map((c) => c.transport), ["primary", "fallback"]);
});

const server = new URL("wss://nycny-speedtest-ookla-01.st.charter.com:8080/ws?");
const origin = [["Origin", "https://www.speedtest.net"]];

test("only Speedtest measurement sockets prefer curl when Epoxy is selected", async () => {
    const calls = [];
    const transport = wrapTransportWithFallback(fakeTransport("epoxy", null, calls),
        () => fakeTransport("libcurl", null, calls), { primaryType: "epoxy" });
    const open = (url, headers) => new Promise((resolve, reject) => {
        transport.connect(url, [], headers, resolve, () => {}, reject, reject);
    });
    await open(server, origin);
    await open(new URL("wss://other.example:5060/ws?"), origin);
    await open(server, [["Origin", "https://www.speedtest.net.example"]]);
    await open(new URL("wss://other.example:8080/chat"), origin);
    assert.deepEqual(calls.map(c => c.transport), ["libcurl", "libcurl", "epoxy", "epoxy"]);
    assert.equal(calls[0].connect, server.href);
});

test("an empty curl error retries once before open, ignores stale events and closes a failed live stream", async () => {
    const attempts = [];
    const events = [];
    const socket = () => ({
        ...fakeTransport("socket"),
        connect(url, protocols, headers, open, message, close, error) {
            attempts.push({ open, message, close, error });
            return [data => events.push(data), () => {}];
        },
    });
    const transport = wrapTransportWithFallback(socket(), socket);
    const [send] = transport.connect(server, [], origin, () => events.push("open"),
        data => events.push(data), code => events.push(code), () => events.push("error"));
    attempts[0].error("");
    send("PING");
    attempts[0].close(1006, "");
    await new Promise(resolve => setImmediate(resolve));
    attempts[1].open("", "");
    attempts[0].open("", "");
    attempts[0].message("stale");
    attempts[1].message("PONG");
    attempts[1].error("Websocket encountered error code 56: Failure when receiving data from the peer");
    attempts[1].close(1006, "");
    send("ignored");
    assert.deepEqual(events, ["open", "PING", "PONG", "error", 1006]);
    assert.equal(attempts.length, 2);
});

test("a silent Speedtest upgrade times out once without timing out the open measurement", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const events = [];
    const stalled = fakeTransport("curl");
    stalled.connect = () => [() => {}, () => events.push("retired")];
    const transport = wrapTransportWithFallback(stalled, () => fakeTransport("epoxy"));
    const opened = new Promise((resolve, reject) => {
        transport.connect(server, [], origin, resolve, () => {}, code => events.push(code), reject);
    });
    t.mock.timers.tick(10000);
    await opened;
    t.mock.timers.tick(60000);
    assert.deepEqual(events, ["retired"]);
});
