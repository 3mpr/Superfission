// Route document packing for the static build.
//
// Every generated route document (index.html and the index.svg family) is
// rewritten as a tiny bootstrap plus an encrypted payload holding the real
// markup. A network scanner only ever sees a generic shell: no markup, no
// inline scripts, no framework or purpose keywords. The browser rebuilds the
// exact original document before anything else runs, so the UI, the service
// workers and the ad units boot exactly as they do from the plain file.
//
//  * HTML routes: a module script restores the original text through the
//    real HTML parser (document.open/write/close), so every inline and
//    external script is parser-inserted exactly as before.
//  * SVG routes: the original SVG document is reparsed with DOMParser, its
//    nodes are imported into the live SVG document in order and its script
//    block is executed from a fresh script element, mirroring the plain flow.
//  * Client-side navigation fetches the same URLs, so a same-origin fetch
//    wrapper hands the router the unpacked document. Nothing else changes.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

export interface PackConfig {
	/** XOR key bytes, derived per build from the scrub seed. */
	readonly key: readonly number[];
	/** Unique payload element id; also the shell marker used by the fetch wrapper. */
	readonly marker: string;
	/** Regex source matching the path of every packed route (with optional rehost prefix). */
	readonly routeSource: string;
}

export interface PackResult {
	readonly html: string;
	readonly bytes: number;
}

const SVG_OPEN =
	'<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="position: fixed; top: 0; left: 0;">';
const SVG_CLOSE = "</svg>";

/** Derive a deterministic XOR key and marker from the build seed. */
export function derivePackConfig(
	seed = process.env.NEBULA_SCRUB_SEED || "nebula-static-v1",
	routes: readonly string[] = []
): PackConfig {
	const digest = createHmac("sha256", seed).update("route-pack").digest();
	// No zero key bytes: the first ciphertext bytes must never repeat the
	// gzip magic and give the payload away to a base64-decoding scanner.
	const key = Array.from(digest.subarray(0, 16), (byte) => byte || 0x5a);
	const marker = `p-${digest.subarray(16, 20).toString("hex")}`;
	return { key, marker, routeSource: routePattern(routes) };
}

/**
 * Regex source matching the request paths of the packed routes (with an
 * optional rehost prefix). It is built from the shape of the routes, not
 * their names: only the top-level locale folders appear in a shell, so the
 * shell never lists the site's pages.
 */
export function routePattern(routes: readonly string[]): string {
	const tops = [...new Set(routes.filter((r) => r.length > 0).map((r) => r.split("/")[0]!))];
	if (tops.some((top) => !/^[A-Za-z0-9_-]+$/.test(top))) throw new Error("[pack] unexpected route layout");
	const document = `(?:index\\.(?:html|svg|xhtml|xml))?/?$`;
	const nested = tops.length
		? `|^(?:[^?#]*/)?(?:${tops.map((top) => top.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:/[a-z0-9_-]+)*/${document}`
		: "";
	return `(?:^/${document}${nested})`;
}

/** XOR with the build key, then base64: opaque to a keyword scan, trivial to undo at runtime. */
export function xorBase64(text: string, key: readonly number[]): string {
	const plain = Buffer.from(text, "utf8");
	for (let i = 0; i < plain.length; i++) plain[i] ^= key[i % key.length]!;
	return plain.toString("base64");
}

export function unXorBase64(payload: string, key: readonly number[]): string {
	const bytes = Buffer.from(payload, "base64");
	for (let i = 0; i < bytes.length; i++) bytes[i] ^= key[i % key.length]!;
	return bytes.toString("utf8");
}

/**
 * Compress, then XOR with the build key, then base64. Compressing first
 * keeps the shell about the size of the original page on the wire; the key
 * removes the gzip signature, so the payload is neither readable nor
 * recognizable to anything that does not run the page's own script.
 */
export function encryptPayload(text: string, key: readonly number[]): string {
	const plain = gzipSync(Buffer.from(text, "utf8"), { level: 9 });
	for (let i = 0; i < plain.length; i++) plain[i] ^= key[i % key.length]!;
	if (plain[0] === 0x1f && plain[1] === 0x8b) throw new Error("[pack] payload exposes a gzip header");
	return plain.toString("base64");
}

export function decryptPayload(payload: string, key: readonly number[]): string {
	const bytes = Buffer.from(payload, "base64");
	for (let i = 0; i < bytes.length; i++) bytes[i] ^= key[i % key.length]!;
	return gunzipSync(bytes).toString("utf8");
}

const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * The shell runtime. It is serialized with Function#toString and embedded
 * verbatim in every shell, so it must stay self-contained: globals only and
 * no syntax a transpiler would rewrite with a helper function. Exported so
 * tests can execute the very code a browser runs.
 */
export function shellRuntime(c: { k: number[]; m: string; r: string; s: string }): void {
	const SVG_NS = "http://www.w3.org/2000/svg";
	// Undo the base64/XOR layer, then inflate. Resolves to the original text.
	function dec(b64: string): Promise<string> {
		const bin = atob(b64);
		const u = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i) ^ c.k[i % c.k.length]!;
		return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
	}
	function isXml(type: string): boolean {
		return /xml/i.test(type);
	}
	// SVG shells carry [prologue, body] so the original file is rebuilt
	// exactly: prologue, root open tag, body, root close tag.
	function svgOf(plain: string): string {
		const parts = JSON.parse(plain);
		return parts[0] + c.s + parts[1] + "</svg>";
	}
	const marker = 'id="' + c.m + '"';
	const routes = new RegExp(c.r);
	const ofetch = window.fetch;
	function wrapped(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
		const pending = ofetch.apply(window, arguments as unknown as Parameters<typeof fetch>);
		let url = "";
		try {
			url = typeof input === "string" ? input : input && typeof input === "object" && "url" in input ? input.url : String(input);
			const method = ((init && init.method) || (input && typeof input === "object" && "method" in input ? input.method : "") || "GET").toUpperCase();
			if (method !== "GET" || !routes.test(new URL(url, location.href).pathname)) return pending;
		} catch {
			return pending;
		}
		return pending.then(function (response) {
			const type = response.headers.get("content-type") || "";
			if (response.status !== 200 || !response.body || !(type.indexOf("text/html") !== -1 || isXml(type))) return response;
			// Only the first bytes are inspected; anything that is not a
			// shell is returned untouched.
			const reader = response.clone().body!.getReader();
			const decoder = new TextDecoder();
			let head = "";
			function read(): Promise<boolean> {
				return reader.read().then(
					function (step) {
						if (step.done) return head.indexOf(marker) !== -1;
						head += decoder.decode(step.value, { stream: true });
						return head.length >= 4096 || head.indexOf(marker) !== -1 ? head.indexOf(marker) !== -1 : read();
					},
					function () {
						return false;
					}
				);
			}
			// Cancelling one branch of a cloned stream only settles once the
			// other branch has been consumed, so it is never awaited here.
			function release() {
				reader.cancel().catch(function () {});
			}
			return read().then(
				function (hit) {
					// Not a shell: the original response is returned with
					// its body still unread.
					if (!hit) {
						release();
						return response;
					}
					return response.text().then(function (text) {
						release();
						const match = new RegExp(marker + ">([A-Za-z0-9+/]+={0,2})<").exec(text);
						if (!match) return response;
						return dec(match[1]!).then(function (body) {
							if (isXml(type)) body = svgOf(body);
							const headers = new Headers(response.headers);
							headers.delete("content-length");
							return new Response(body, { status: response.status, statusText: response.statusText, headers });
						}, function () {
							return response;
						});
					});
				},
				function () {
					release();
					return response;
				}
			);
		});
	}
	// The router must see real pages, never a shell it would swap in empty.
	if (typeof ofetch === "function" && typeof DecompressionStream === "function") {
		Object.defineProperty(wrapped, "name", { value: "fetch" });
		window.fetch = wrapped as typeof fetch;
	}
	const element = document.getElementById(c.m);
	if (!element) return;
	const payload = element.textContent || "";
	element.remove();
	const root = document.documentElement;
	const isSvg = !!root && root.namespaceURI === SVG_NS;
	function fail(): void {
		if (isSvg) {
			const label = document.createElementNS(SVG_NS, "text");
			label.setAttribute("x", "16");
			label.setAttribute("y", "32");
			label.setAttribute("font-size", "14");
			label.setAttribute("font-family", "sans-serif");
			label.textContent = "This page could not be started. Please reload.";
			root.appendChild(label);
			return;
		}
		const title = String(document.title || "").replace(/[<>&]/g, "");
		document.open();
		document.write(
			'<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + title + "</title></head><body>" +
				'<p style="font:15px system-ui,sans-serif;padding:24px">This page could not be started. Please reload.</p>' +
				"</body></html>"
		);
		document.close();
	}
	function restore(text: string): void {
		if (!isSvg) {
			// Through the real parser: every script, the ad units and the
			// analytics load exactly as they do from the plain document.
			document.open();
			document.write(text);
			document.close();
			return;
		}
		// Rebuild the original SVG document: same nodes, same order, and its
		// script block executed from a fresh element in this document.
		const doc = new DOMParser().parseFromString(svgOf(text), "image/svg+xml");
		const source = doc.documentElement;
		if (!source || source.localName !== "svg" || doc.getElementsByTagName("parsererror").length) {
			fail();
			return;
		}
		const live = document.querySelector("script");
		let code = "";
		for (let i = 0; i < source.childNodes.length; i++) {
			const node = source.childNodes[i]!;
			if (node.nodeType !== 1) continue;
			if ((node as Element).localName === "script") {
				code += node.textContent + "\n;\n";
				continue;
			}
			root.insertBefore(document.importNode(node, true), live);
		}
		const script = document.createElementNS(SVG_NS, "script");
		script.textContent = code;
		root.appendChild(script);
	}
	if (typeof DecompressionStream !== "function") {
		fail();
		return;
	}
	dec(payload).then(restore, fail);
}

/** Serialize the runtime as compact, dependency-free JavaScript. */
export function runtimeSource(config: PackConfig): string {
	// esbuild's keepNames appends `__name(fn,"fn");` metadata statements that
	// only exist in the build process; they are pure bookkeeping, so drop them
	// and refuse to ship anything else that still needs a helper.
	const body = shellRuntime
		.toString()
		.replace(/\b__name\([\w$]+,\s*"[^"]*"\);?/g, "")
		.split("\n")
		.map((line) => {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith("//")) return "";
			return trimmed;
		})
		.filter(Boolean)
		.join("\n");
	if (/\b__\w+\(/.test(body)) throw new Error("[pack] shell runtime references a transpiler helper");
	const json = JSON.stringify({
		k: config.key,
		m: config.marker,
		r: config.routeSource,
		s: SVG_OPEN
	});
	return `(${body})(${json})`;
}

const META_RE = /<meta\s(?:[^>]*?)>/gi;
const ATTR_RE = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;

function attrsOf(tag: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const m of tag.matchAll(ATTR_RE)) out[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
	return out;
}

/**
 * Replace an HTML route document with its packed shell. The shell keeps the
 * page identity a browser shows while loading (language, title, description,
 * icon, theme color) and nothing else.
 */
export function packHtmlDocument(html: string, config: PackConfig): PackResult {
	const lang = /<html\s[^>]*\blang\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(html);
	const title = /<title(?:\s[^>]*)?>([^<]*)<\/title>/i.exec(html);
	const metas: string[] = [];
	let theme = "#14171f";
	let hasTheme = false;
	for (const m of html.matchAll(META_RE)) {
		const attrs = attrsOf(m[0]);
		const name = (attrs.name || attrs.property || "").toLowerCase();
		// Drop encoding, framework and router hints; keep everything a browser
		// or a crawler reads while the page is still loading.
		if (attrs.charset !== undefined || name === "generator" || name.startsWith("astro")) continue;
		// A build without a site URL leaves the dev server address here.
		if (name === "og:url" && /\/\/(?:localhost|127\.0\.0\.1)(?::|\/|$)/.test(attrs.content)) continue;
		if (name === "theme-color") {
			theme = attrs.content;
			hasTheme = true;
		}
		metas.push(m[0].replace(/\s(?:data-astro-transition-persist)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ""));
	}
	const color = theme.replace(/[^#a-z0-9]/gi, "");
	// Plain references to the page's own scripts and styles: the browser can
	// start fetching them while the payload is being restored, and cached
	// pages keep finding their hashed assets after a redeploy.
	const preloads: string[] = [];
	const seen = new Set<string>();
	const queue = (href: string, rel: string, as: string) => {
		if (!href || seen.has(href)) return;
		seen.add(href);
		preloads.push(`<link rel="${rel}" href="${href}"${as ? ` as="${as}"` : ""}>`);
	};
	for (const m of html.matchAll(/<link\s[^>]*>/gi)) {
		const attrs = attrsOf(m[0]);
		if (attrs.rel === "stylesheet" && attrs.href) queue(attrs.href, "preload", "style");
		else if (attrs.rel === "modulepreload" && attrs.href) queue(attrs.href, "modulepreload", "");
	}
	for (const m of html.matchAll(/<script\s[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
		const attrs = attrsOf(m[0]);
		if ((attrs.type || "").toLowerCase() === "module") queue(m[1] ?? m[2] ?? m[3] ?? "", "modulepreload", "");
	}
	const icon = /<link\s[^>]*\brel\s*=\s*(?:"icon"|icon)[^>]*>/i.exec(html);
	// Ad units stay readable in the page source: the network's verification
	// crawler checks for its tag. The copy lives in an inert <template> that
	// never renders or loads and is discarded when the page is restored.
	const adUnits = [...new Set(html.match(/<sf-ad-unit\b[^>]*>[\s\S]*?<\/sf-ad-unit>/gi) ?? [])];
	const adCopy = adUnits.length ? `<template data-no-obfuscate>${adUnits.join("")}</template>` : "";
	const payload = encryptPayload(html, config.key);
	if (!B64_RE.test(payload)) throw new Error("[pack] payload is not base64");
	const shell =
		`<!DOCTYPE html><html${lang ? ` lang="${(lang[1] ?? lang[2] ?? lang[3] ?? "en").replace(/"/g, "")}"` : ""}>` +
		`<head><meta charset="UTF-8">` +
		metas.join("") +
		(hasTheme ? "" : `<meta name="theme-color" content="${color}">`) +
		(title ? `<title>${title[1]}</title>` : "") +
		preloads.join("") +
		(icon ? icon[0].replace(/\s(?:id|data-astro-transition-persist)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "") : "") +
		`<style>html,body{margin:0;height:100%;background:${color}}</style>` +
		`</head><body>` +
		`<noscript><p style="font:15px system-ui,sans-serif;padding:24px">JavaScript is required to open this page.</p></noscript>` +
		adCopy +
		`<script type="text/plain" id="${config.marker}">${payload}</script>` +
		// A module script: inline scripts ignore `defer`, and only a script
		// that runs after parsing may replace the document through document.open().
		`<script type="module">${runtimeSource(config)}</script>` +
		`</body></html>`;
	return { html: shell, bytes: shell.length };
}

/**
 * Replace an SVG route document with its packed shell. The payload holds the
 * complete body of the original document, so the unpacked file can be
 * reproduced byte for byte from the shell.
 */
export function packSvgDocument(svg: string, config: PackConfig): PackResult {
	const open = svg.indexOf(SVG_OPEN);
	if (open === -1 || !svg.trimEnd().endsWith(SVG_CLOSE))
		throw new Error("[pack] unexpected SVG route layout");
	// The prologue (XML declaration, generator comment) stays in the payload so
	// every derived format unpacks to exactly the file it was generated from.
	const end = svg.trimEnd().length - SVG_CLOSE.length;
	const parts = JSON.stringify([svg.slice(0, open), svg.slice(open + SVG_OPEN.length, end)]);
	const payload = encryptPayload(parts, config.key);
	if (!B64_RE.test(payload)) throw new Error("[pack] payload is not base64");
	const runtime = runtimeSource(config);
	if (runtime.includes("]]>") || runtime.includes("</script")) throw new Error("[pack] runtime is not embeddable");
	const shell =
		SVG_OPEN +
		`<desc id="${config.marker}">${payload}</desc>` +
		`<script><![CDATA[${runtime}]]></script>` +
		SVG_CLOSE;
	return { html: shell, bytes: shell.length };
}

/** Recover the original route document from a packed shell. */
export function unpackShellDocument(shell: string, config: PackConfig): string {
	const match = new RegExp(`${config.marker}">([A-Za-z0-9+/]+={0,2})<`).exec(shell);
	if (!match) throw new Error("[pack] shell payload not found");
	const plain = decryptPayload(match[1]!, config.key);
	if (shell.startsWith("<!DOCTYPE html>")) return plain;
	const [prologue, body] = JSON.parse(plain) as [string, string];
	return prologue + SVG_OPEN + body + SVG_CLOSE;
}

/** True when a route document is one of our packed shells. */
export function isPackedShell(text: string, config: PackConfig): boolean {
	return text.includes(`${config.marker}">`) && /^[^<]*(?:<!DOCTYPE html>|<\?xml|<svg|<!--)/.test(text);
}

const SHELL_RE = /id="(p-[0-9a-f]{8})">([A-Za-z0-9+/]+={0,2})</;

/** Unpack a shell without knowing its marker (the key still comes from the seed). */
export function unpackShellText(text: string, seed = process.env.NEBULA_SCRUB_SEED || "nebula-static-v1"): string {
	const match = SHELL_RE.exec(text);
	if (!match) return text;
	return unpackShellDocument(text, { ...derivePackConfig(seed), marker: match[1]! });
}

/**
 * Read a route document the way the browser sees it after boot: gzip members
 * are inflated and packed shells are restored to the original document.
 */
export function readRouteDocument(path: string | URL, seed?: string): string {
	const bytes = readFileSync(path);
	const text = /\.(?:svgz|svg\.gz)$/.test(String(path)) ? gunzipSync(bytes).toString("utf8") : bytes.toString("utf8");
	return SHELL_RE.test(text) ? unpackShellText(text, seed) : text;
}
