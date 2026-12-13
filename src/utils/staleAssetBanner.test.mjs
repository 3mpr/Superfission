import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { JSDOM } from "jsdom";

// The stale-asset banner is a deliberately self-contained inline script in
// Layout.astro (it must run even when the module graph failed to load), so
// this test extracts the exact shipped source and exercises it in jsdom.
const layout = await readFile(new URL("../layouts/Layout.astro", import.meta.url), "utf8");
const inlineScripts = [...layout.matchAll(/<script is:inline>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
const source = inlineScripts.find((script) => script.includes("sf-stale-banner"));
assert.ok(source, "Layout.astro should contain the stale-asset inline script");

function fixture() {
    const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
        url: "https://superfission.example/en_US/",
        runScripts: "outside-only",
    });
    vm.runInContext(source, dom.getInternalVMContext());
    const banner = () => dom.window.document.getElementById("sf-stale-banner");
    const resourceError = (tagName, props = {}) => {
        const el = dom.window.document.createElement(tagName);
        Object.assign(el, props);
        // Must be in the document tree: capture listeners on window only
        // see the event when there is a capture path to the target.
        dom.window.document.head.appendChild(el);
        el.dispatchEvent(new dom.window.Event("error"));
        el.remove();
    };
    return { dom, window: dom.window, banner, resourceError };
}

test("a failed stylesheet or module script shows one Reload banner", () => {
    const { window, banner, resourceError } = fixture();
    assert.equal(banner(), null, "no banner before any failure");

    resourceError("link", { rel: "stylesheet" });
    const first = banner();
    assert.ok(first, "stylesheet failure shows the banner");
    assert.match(first.textContent, /Reload to get the latest version/);
    const button = first.querySelector("button");
    assert.equal(button?.textContent, "Reload");
    assert.equal(typeof button?.onclick, "function");

    // Deduplicated: more failures do not stack banners.
    resourceError("script");
    resourceError("link", { rel: "modulepreload" });
    assert.equal(window.document.querySelectorAll("#sf-stale-banner").length, 1);
});

test("a failed module script alone shows the banner", () => {
    const { banner, resourceError } = fixture();
    resourceError("script");
    assert.ok(banner(), "script load failure shows the banner");
});

test("ordinary runtime errors and unrelated resources are ignored", () => {
    const { window, banner, resourceError } = fixture();
    window.dispatchEvent(new window.Event("error"));
    resourceError("link", { rel: "icon" });
    resourceError("img");
    assert.equal(banner(), null);
});

test("a failed dynamic import rejection shows the banner", () => {
    const { window, banner } = fixture();
    const event = new window.Event("unhandledrejection");
    event.reason = new Error("Failed to fetch dynamically imported module: https://cdn.example/_astro/agentTools.js");
    window.dispatchEvent(event);
    assert.ok(banner());

    const other = fixture();
    const unrelated = new other.window.Event("unhandledrejection");
    unrelated.reason = new Error("some ordinary rejection");
    other.window.dispatchEvent(unrelated);
    assert.equal(other.banner(), null);
});
