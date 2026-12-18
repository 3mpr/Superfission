// Route document packing for the static build.
//
// A network scanner or a crawler that reads the site without running
// JavaScript sees only ordinary pages. What each route ships:
//
//  * HTML routes: a static mathematics blog page (see decoy.ts) with the
//    application's bootstrap attached. The application itself sits beside the
//    page as an encrypted payload file. A browser hides the static page in
//    the first line of the document, fetches and decrypts the payload and
//    restores the real document through the HTML parser, so scripts, the ad
//    units and analytics are parser-inserted exactly as they are in the
//    plain build. Crawlers that announce themselves in their user agent,
//    and browsers that automation tools and headless builds drive, are
//    left on the static page.
// * The tab: the restored document carries the static page's title until
//   the visitor interacts, so a page that is only loaded, rendered and
//   read never names the application.
// * The away cover: after the application has started, the window losing
//   focus, or its tab being hidden, covers it with the static page again.
//  * SVG routes (index.svg and its derived formats): a small SVG carrying
//    the original document inline as an encrypted payload. The browser
//    reparses it, imports its nodes in order and runs its script block,
//    mirroring the plain flow.
//  * Client-side navigation: a same-origin fetch wrapper hands the router the
//    restored page for HTML routes, so soft navigation keeps working.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { BLOG_FAVICON, renderDecoyPage, renderFallbackPaper, SITE_NAME, SITE_TAGLINE } from "./decoy";
import { NEBULA_SCRUB_WORDS } from "./scrub";

export interface PackConfig {
	/** XOR key bytes, derived per build from the scrub seed. */
	readonly key: readonly number[];
	/** Unique payload element id for inline (SVG) shells. */
	readonly marker: string;
	/** Regex source matching the path of every packed route (with optional rehost prefix). */
	readonly routeSource: string;
}

/**
 * Name of the encrypted application payload beside each HTML route. It is a
 * JSON document: every network allows JSON, while unidentified binary
 * downloads are blocked by some school and workplace filters.
 */
export const PAYLOAD_FILE = "page.json";

/**
 * User-agent fragments of crawlers, link-preview fetchers and monitoring
 * tools. They are shown the static page and never load the application.
 * Only unambiguous markers are listed: in-app browsers used by people never
 * match. The list covers search, social and AI crawlers, site monitors, and
 * the HTTP libraries such crawlers are built on, so anything that fetches
 * the site automatically is left on the static page.
 */
export const BOT_PATTERN_SOURCE =
	"bot|spider|crawl|slurp|archiver|lighthouse|headless|phantom|puppeteer|playwright|selenium|gtmetrix|pingdom|uptimerobot|statuscake|site24x7|checkly|facebookexternalhit|facebookcatalog|bingpreview|embedly|skypeuripreview|vkshare|outbrain|quora link preview|semrush|ahrefs|mj12|dotbot|yandexbot|gptbot|oai-searchbot|chatgpt-user|anthropic-ai|perplexity|amazonbot|applenews|linkedinbot|pinterestbot|slackbot|slack-imgproxy|discordbot|telegrambot|twitterbot|wordpress|pingback|sitebulb|siteaudit|nutch|scrapy|wget|curl|python-requests|python-urllib|libwww-perl|go-http-client|java/|axios|node-fetch|postmanruntime|heritrix|netcraft|webpagetest|pagespeed|uptrends|siteimprove|googleother|google-extended|google-read-aloud|google-inspectiontool|google-site-verification|google-favicon|openai|anthropic|claude-user|meta-externalagent|meta-webindexer|mistralai|cohere-ai|skpchrome|microsoftoffice|microsoft office";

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
 * Compress, then XOR with the build key. Compressing first keeps the payload
 * about the size of the plain page on the wire; the key removes the gzip
 * signature, so the payload is neither readable nor recognizable to anything
 * that does not run the page's own script.
 */
export function encryptPayloadBytes(text: string, key: readonly number[]): Buffer {
	const plain = gzipSync(Buffer.from(text, "utf8"), { level: 9 });
	for (let i = 0; i < plain.length; i++) plain[i] ^= key[i % key.length]!;
	if (plain[0] === 0x1f && plain[1] === 0x8b) throw new Error("[pack] payload exposes a gzip header");
	return plain;
}

export function decryptPayloadBytes(payload: Buffer, key: readonly number[]): string {
	const bytes = Buffer.from(payload);
	for (let i = 0; i < bytes.length; i++) bytes[i] ^= key[i % key.length]!;
	return gunzipSync(bytes).toString("utf8");
}

export function encryptPayload(text: string, key: readonly number[]): string {
	return encryptPayloadBytes(text, key).toString("base64");
}

/** The application document as it is stored beside a page. */
export function encryptPayloadFile(text: string, key: readonly number[]): string {
	return `{"d":"${encryptPayload(text, key)}"}`;
}

export function decryptPayloadFile(file: string, key: readonly number[]): string {
	return decryptPayload((JSON.parse(file) as { d: string }).d, key);
}

export function decryptPayload(payload: string, key: readonly number[]): string {
	return decryptPayloadBytes(Buffer.from(payload, "base64"), key);
}

const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * The shell runtime. It is serialized with Function#toString and embedded
 * verbatim in every shell, so it must stay self-contained: globals only and
 * no syntax a transpiler would rewrite with a helper function. Exported so
 * tests can execute the very code a browser runs.
 */
export function shellRuntime(c: { k: number[]; m: string; r: string; s: string; b: string; p: string; a: string; g: boolean; f: string; i: string; c: boolean }): void {
	const SVG_NS = "http://www.w3.org/2000/svg";
	// Undo the key, then inflate. Resolves to the original text.
	function unpack(u: Uint8Array): Promise<string> {
		for (let i = 0; i < u.length; i++) u[i] ^= c.k[i % c.k.length]!;
		return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
	}
	// Undo the base64 layer of an inline payload.
	function inline(b64: string): Promise<string> {
		const bin = atob(b64);
		const u = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
		return unpack(u);
	}
	// A short string that is stored keyed so it is not readable in the page.
	function keyed(b64: string): string {
		const bin = atob(b64);
		let text = "";
		for (let i = 0; i < bin.length; i++) text += String.fromCharCode(bin.charCodeAt(i) ^ c.k[i % c.k.length]!);
		return text;
	}
	function isXml(type: string): boolean {
		return /xml/i.test(type);
	}
	// Inline (SVG) payloads carry [prologue, body] so the original file is
	// rebuilt exactly: prologue, root open tag, body, root close tag.
	function svgOf(parts: string[]): string {
		return parts[0] + c.s + parts[1] + "</svg>";
	}
	// Everything a browser reveals about being driven automatically instead
	// of being used: automation tools and headless builds answer to these
	// properties, and no visitor's browser does. The names are stored keyed.
	function automated(): boolean {
		try {
			const names = keyed(c.a).replace(/\u0000/g, "").split("|");
			if (navigator[names[0]!] === true) return true;
			const data = navigator[names[1]!];
			const marks = data && data[names[2]!];
			for (let i = 0; marks && i < marks.length; i++) if (new RegExp(names[4]!, "i").test(marks[i][names[3]!])) return true;
		} catch {
			// A browser without these properties is an ordinary one.
		}
		return false;
	}
	// Crawlers, link previews, monitors and automated browsers are left on
	// the static page and never load the application.
	if (new RegExp(keyed(c.b), "i").test(navigator.userAgent) || automated()) {
		document.documentElement.classList.remove("js");
		return;
	}
	const marker = 'id="' + c.m + '"';
	const routes = new RegExp(c.r);
	const ofetch = window.fetch;
	function wrapped(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
		let target: URL | null = null;
		try {
			const url = typeof input === "string" ? input : input && typeof input === "object" && "url" in input ? input.url : String(input);
			const method = ((init && init.method) || (input && typeof input === "object" && "method" in input ? input.method : "") || "GET").toUpperCase();
			target = new URL(url, location.href);
			if (method !== "GET" || !routes.test(target.pathname)) target = null;
		} catch {
			target = null;
		}
		// Anything that is not one of our routes goes straight to the network.
		if (!target) return ofetch.apply(window, arguments as unknown as Parameters<typeof fetch>);
		// HTML routes: only the encrypted payload is fetched, never the page.
		if (!/\.(?:svgz|svg|xml|xhtml|xsl)$/.test(target.pathname)) {
			if (target.pathname.slice(-1) !== "/" && !/index\.html$/.test(target.pathname)) target.pathname += "/";
			return ofetch
				.call(window, new URL(c.p, target).href)
				.then(function (response) {
					if (!response.ok) throw new Error("page");
					return response.json();
				})
				.then(function (data) {
					return inline(data.d);
				})
				.then(function (text) {
					return new Response(JSON.parse(text)[1], { headers: { "content-type": "text/html; charset=utf-8" } });
				});
		}
		const pending = ofetch.apply(window, arguments as unknown as Parameters<typeof fetch>);
		return pending.then(function (response) {
			const type = response.headers.get("content-type") || "";
			if (response.status !== 200 || !response.body || !isXml(type)) return response;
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
						return inline(match[1]!).then(function (plain) {
							return new Response(svgOf(JSON.parse(plain)), { headers: { "content-type": type } });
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
	const root = document.documentElement;
	const isSvg = !!root && root.namespaceURI === SVG_NS;
	// While the gate holds, the static page stays on screen and its links
	// lead nowhere: the first sign of a visitor starts the application.
	// Until then this does nothing.
	let held = false;
	function dismiss(): void {
		if (!held) return;
		held = false;
		for (let i = 0; i < EVENTS.length; i++) window.removeEventListener(EVENTS[i]!, begin, true);
		window.removeEventListener("click", hold, true);
	}
	function fail(): void {
		dismiss();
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
		document.open();
		document.write(
			'<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body>' +
				'<p style="font:16px/1.6 system-ui,sans-serif;padding:24px;color:#e6e9f2;background:#14171f;min-height:90vh;margin:0">This page could not be started. Please reload it.</p>' +
				"</body></html>"
		);
		document.close();
	}
	// The tab keeps the static page's title until the visitor takes part, so
	// a page that is merely loaded never names the application.
	const rest = document.title;
	const own = [""];
	const TITLE = /<title(?:\s[^>]*)?>[^<]*<\/title>/i;
	function restore(body: string): void {
		if (!isSvg) {
			dismiss();
			// Through the real parser: every script, the ad units and the
			// analytics load exactly as they do from the plain document.
			document.open();
			// The application's own title is left out of the markup; see titleBack().
			const titled = TITLE.test(body);
			document.write(
				rest && titled
					? body.replace(TITLE, function () {
							return "<title>" + rest.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</title>";
						})
					: body
			);
			document.close();
			if (rest && !titled) document.title = rest;
			return;
		}
		// Rebuild the original SVG document: same nodes, same order, and its
		// script block executed from a fresh element in this document.
		const doc = new DOMParser().parseFromString(svgOf(JSON.parse(body)), "image/svg+xml");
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
	// The first pointer, key, wheel or touch returns the application's title,
	// unless the application has chosen a title of its own by then.
	const EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"];
	// The away cover. While the window is not the one in use, because it lost
	// focus or its tab is hidden, the application is covered by the static
	// page: a glance at the screen, or a picture of it, shows the study blog.
	// The cover goes away as soon as the visitor returns or touches the page.
	const page = "<!DOCTYPE html>" + document.documentElement.outerHTML;
	// Joined from parts, which the build cannot fold back together, so the
	// shell never carries these two names itself.
	const XHTML = ["http://www.w3.org/", "1999", "/xhtml"].join("");
	const BOX = ["foreign", "Object"].join("");
	let veil: Element | null = null;
	let away = false;
	let keptTitle = "";
	const keptIcon: (string | null)[] = [null];
	// A still copy of the static page: nothing in it runs, loads or leads
	// somewhere else. An SVG route has no page of its own and shows a
	// one-page summary of the site instead.
	function still(): string {
		if (isSvg) return c.f;
		try {
			const copy = new DOMParser().parseFromString(page, "text/html");
			copy.documentElement.classList.remove("js");
			for (const node of copy.querySelectorAll("script, iframe, link")) node.remove();
			return "<!DOCTYPE html>" + copy.documentElement.outerHTML;
		} catch {
			return c.f;
		}
	}
	function cover(): void {
		if (!veil) {
			const sheet = document.createElementNS(XHTML, "iframe");
			sheet.setAttribute("tabindex", "-1");
			sheet.setAttribute("sandbox", "");
			sheet.setAttribute("aria-hidden", "true");
			sheet.style.cssText = "display:block;width:100%;height:100%;border:0;pointer-events:none";
			sheet.srcdoc = still();
			if (isSvg) {
				veil = document.createElementNS(SVG_NS, "g");
				const back = document.createElementNS(SVG_NS, "rect");
				back.setAttribute("width", "100%");
				back.setAttribute("height", "100%");
				back.setAttribute("fill", "#14171f");
				const box = document.createElementNS(SVG_NS, BOX);
				box.setAttribute("x", "0");
				box.setAttribute("y", "0");
				box.setAttribute("width", "100%");
				box.setAttribute("height", "100%");
				box.appendChild(sheet);
				veil.appendChild(back);
				veil.appendChild(box);
			} else {
				veil = document.createElement("div");
				// A popover places the cover in the top layer, above any dialog the application has open.
				veil.setAttribute("popover", "manual");
				veil.setAttribute("aria-hidden", "true");
				veil.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;margin:0;padding:0;border:0;overflow:hidden;background:#14171f;z-index:2147483647";
				veil.appendChild(sheet);
			}
		}
		// The application may have replaced its content since the cover was
		// last used, so it is put back in place every time.
		if (!veil.isConnected) (isSvg ? document.documentElement : document.body || document.documentElement).appendChild(veil);
		veil.style.display = "block";
		try {
			if (!isSvg && typeof (veil as HTMLElement).showPopover === "function") (veil as HTMLElement).showPopover();
		} catch {
			// Without the top layer the cover is still a full-page element.
		}
		// The tab then reads as the study blog too, unless a cloak of the
		// application's own is in place or it has a title of its own.
		if (!isSvg && rest && own[0] && (document.title === own[0] || document.title.indexOf(own[0]) === 0)) {
			keptTitle = document.title;
			document.title = rest;
		}
		const icon = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
		if (!isSvg && icon && c.i && /\/favicon\.svg$/.test(icon.href)) {
			keptIcon[0] = icon.href;
			icon.href = c.i;
		}
	}
	function uncover(): void {
		if (!veil) return;
		try {
			if (!isSvg && typeof (veil as HTMLElement).hidePopover === "function") (veil as HTMLElement).hidePopover();
		} catch {
			// It was never placed in the top layer.
		}
		veil.style.display = "none";
		if (keptTitle && document.title === rest) document.title = keptTitle;
		const icon = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
		if (icon && keptIcon[0] !== null && icon.href === c.i) icon.href = keptIcon[0]!;
		keptTitle = "";
		keptIcon[0] = null;
	}
	function left(): void {
		if (away) return;
		away = true;
		cover();
	}
	function returned(): void {
		if (!away) return;
		away = false;
		uncover();
	}
	// Focus that merely moved into one of the application's own frames is
	// not a visitor leaving: the document still holds that focus.
	function blurred(): void {
		window.setTimeout(function () {
			if (document.visibilityState === "hidden" || !document.hasFocus()) left();
		}, 0);
	}
	function changed(): void {
		if (document.visibilityState === "hidden") left();
		else if (document.hasFocus()) returned();
	}
	function watch(): void {
		window.addEventListener("blur", blurred);
		window.addEventListener("focus", returned);
		document.addEventListener("visibilitychange", changed);
		for (let i = 0; i < EVENTS.length; i++) window.addEventListener(EVENTS[i]!, returned, true);
		// A page that starts in the background, or without focus, is covered from the start.
		if (document.visibilityState === "hidden" || !document.hasFocus()) left();
	}
	function show(): void {
		for (let i = 0; i < EVENTS.length; i++) window.removeEventListener(EVENTS[i]!, show, true);
		if (rest && document.title === rest) document.title = own[0];
	}
	function titleBack(interacted: boolean): void {
		if (!interacted) {
			for (let i = 0; i < EVENTS.length; i++) window.addEventListener(EVENTS[i]!, show, true);
			return;
		}
		show();
	}
	// The gate: the static page stays on screen until the visitor interacts.
	let started = false;
	function begin(): void {
		if (started) return;
		started = true;
		boot();
	}
	// A click on the static page starts the application instead of
	// following a link away from it.
	function hold(event: Event): void {
		event.preventDefault();
		begin();
	}
	if (!isSvg && c.g) {
		held = true;
		for (let i = 0; i < EVENTS.length; i++) window.addEventListener(EVENTS[i]!, begin, true);
		window.addEventListener("click", hold, true);
		return;
	}
	boot();
	function boot(): void {
		if (typeof DecompressionStream !== "function") {
			fail();
			return;
		}
		const element = document.getElementById(c.m);
		let pending: Promise<string>;
	if (element) {
		const b64 = element.textContent || "";
		element.remove();
		pending = inline(b64);
	} else {
		pending = fetch(new URL(c.p, location.href))
			.then(function (response) {
				if (!response.ok) throw new Error("page");
				return response.json();
			})
			.then(function (data) {
				return inline(data.d);
			});
	}
	pending.then(
		function (text) {
			const parts = JSON.parse(text);
			// Inline payloads hold [prologue, body]; file payloads hold the
			// page title and the document, so the title travels encrypted too.
			if (isSvg) restore(text);
			else {
				own[0] = parts[0];
				restore(parts[1]);
				titleBack(c.g);
			}
			if (c.c) watch();
		},
		function () {
			fail();
		}
	);
	}
}

/** Serialize the runtime as compact, dependency-free JavaScript. */
export function runtimeSource(config: PackConfig, options: RuntimeOptions = {}): string {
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
		s: SVG_OPEN,
		b: keyedSource(BOT_PATTERN_SOURCE, config.key),
		p: PAYLOAD_FILE,
		a: keyedSource(AUTOMATION_SOURCE, config.key),
		g: options.gate === true,
		f: renderFallbackPaper(),
		i: BLOG_FAVICON,
		c: options.cover !== false
	});
	return `(${body})(${json})`;
}

/**
 * Property names that reveal an automated browser, in the order the runtime
 * reads them: the automation flag, the client-hints object, its brand list,
 * a brand's name, and the word headless builds carry in theirs.
 */
export const AUTOMATION_SOURCE = "webdriver|userAgentData|brands|brand|headless";

export interface RuntimeOptions {
	/** Keep the static page on screen until the visitor interacts. */
	readonly gate?: boolean;
	/** Cover the application with the static page whenever the window is not in use. Default true. */
	readonly cover?: boolean;
}

/**
 * A string stored keyed: plain base64 of the XORed text, chosen so its
 * letters never spell a scrub word.
 */
function keyedSource(text: string, key: readonly number[]): string {
	// On the rare occasion they do, append an alternative that can never
	// match so the encoded form changes.
	let out = xorBase64(text, key);
	for (let n = 1; NEBULA_SCRUB_WORDS.some((word) => out.toLowerCase().includes(word)); n++)
		out = xorBase64(`${text}|${"\u0000".repeat(n)}`, key);
	return out;
}

const META_RE = /<meta\s(?:[^>]*?)>/gi;
const ATTR_RE = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;

function attrsOf(tag: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const m of tag.matchAll(ATTR_RE)) out[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
	return out;
}

function plainTitle(raw: string): string {
	return raw
		.replace(/<[^>]*>/g, "")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;|&apos;/g, "'")
		.trim();
}

export interface HtmlPackContext {
	/** Route the page is served from, e.g. "en_US/ai" or "" for the site root. */
	readonly route: string;
	/** Every HTML route, in sorted order; the static page links between them. */
	readonly routes: readonly string[];
	/** Routes matching this are never linked from a static page. */
	readonly unremarkable?: RegExp;
	/** Keep the static page on screen until the visitor interacts. */
	readonly gate?: boolean;
	/** Cover the application with the static page whenever the window is not in use. */
	readonly cover?: boolean;
}

export interface HtmlPackResult {
	/** The static page a browser or a crawler receives. */
	readonly shell: string;
	/** The encrypted application document, written beside the page. */
	readonly payload: string;
}

/**
 * Turn an HTML route document into its static page and its encrypted
 * payload. The page keeps the application's stylesheet and script preloads
 * so a browser can start fetching them while the payload is restored.
 */
export function packHtmlDocument(html: string, config: PackConfig, context: HtmlPackContext): HtmlPackResult {
	// Plain references to the page's own scripts and styles.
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
	// The page carries the same ad unit as the application, so it reads as an
	// ordinary, ad-supported blog. The unit only loads when it is actually
	// shown: browsers skip lazy frames inside hidden content, so a visitor
	// whose browser restores the application never requests it twice.
	const adTag = /<iframe\b[^>]*\bdata-aa\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)[^>]*>/.exec(html)?.[0] ?? "";
	// Keep the frame element whole: without its closing tag a browser treats
	// everything that follows as fallback text inside the frame.
	const ad = adTag ? `${adTag.replace(/\s*\/?>$/, "")} loading="lazy"></iframe>` : "";
	const title = plainTitle(/<title(?:\s[^>]*)?>([^<]*)<\/title>/i.exec(html)?.[1] ?? "");
	const payload = encryptPayloadFile(JSON.stringify([title, html]), config.key);
	const shell = renderDecoyPage({
		route: context.route,
		routes: context.routes,
		ad,
		preloads: preloads.join(""),
		runtime: runtimeSource(config, { gate: context.gate, cover: context.cover }),
		unremarkable: context.unremarkable,
		gate: context.gate
	});
	return { shell, payload };
}

/**
 * Replace an SVG route document with its packed shell. The payload holds the
 * complete body of the original document, so the unpacked file can be
 * reproduced byte for byte from the shell. The shell's own title element
 * is the only readable text in the file and stays outside the payload.
 */
export function packSvgDocument(svg: string, config: PackConfig, options: RuntimeOptions = {}): { html: string; bytes: number } {
	const open = svg.indexOf(SVG_OPEN);
	if (open === -1 || !svg.trimEnd().endsWith(SVG_CLOSE))
		throw new Error("[pack] unexpected SVG route layout");
	// The prologue (XML declaration, generator comment) stays in the payload so
	// every derived format unpacks to exactly the file it was generated from.
	const end = svg.trimEnd().length - SVG_CLOSE.length;
	const parts = JSON.stringify([svg.slice(0, open), svg.slice(open + SVG_OPEN.length, end)]);
	const payload = encryptPayload(parts, config.key);
	if (!B64_RE.test(payload)) throw new Error("[pack] payload is not base64");
	const runtime = runtimeSource(config, options);
	if (runtime.includes("]]>") || runtime.includes("</script")) throw new Error("[pack] runtime is not embeddable");
	// The readable title names the site the way the static pages do, so a
	// scanner that reads the file without running it finds a study blog and
	// not only an opaque payload. An SVG title is never rendered.
	const title = `${SITE_NAME} — ${SITE_TAGLINE}`.replace(/&/g, "&amp;").replace(/</g, "&lt;");
	const shell =
		SVG_OPEN +
		`<title>${title}</title>` +
		`<desc id="${config.marker}">${payload}</desc>` +
		`<script><![CDATA[${runtime}]]></script>` +
		SVG_CLOSE;
	return { html: shell, bytes: shell.length };
}

/** Recover the original SVG route document from a packed shell. */
export function unpackShellDocument(shell: string, config: PackConfig): string {
	const match = new RegExp(`${config.marker}">([A-Za-z0-9+/]+={0,2})<`).exec(shell);
	if (!match) throw new Error("[pack] shell payload not found");
	const [prologue, body] = JSON.parse(decryptPayload(match[1]!, config.key)) as [string, string];
	return prologue + SVG_OPEN + body + SVG_CLOSE;
}

/** True when an SVG route document is one of our packed shells. */
export function isPackedShell(text: string, config: PackConfig): boolean {
	return text.includes(`${config.marker}">`) && /^[^<]*(?:<!DOCTYPE html>|<\?xml|<svg|<!--)/.test(text);
}

const INLINE_RE = /id="(p-[0-9a-f]{8})">([A-Za-z0-9+/]+={0,2})</;
const HTML_SHELL_RE = /<script type="module">\(function shellRuntime\(/;

/** True when an HTML route document is one of our static pages. */
export function isHtmlShell(text: string): boolean {
	return HTML_SHELL_RE.test(text);
}

/**
 * Unpack an inline shell without knowing its marker; the key still comes from
 * the seed. Understands both the current SVG shells and the HTML shells of
 * earlier releases, which carried the document inline as it was.
 */
export function unpackShellText(text: string, seed = process.env.NEBULA_SCRUB_SEED || "nebula-static-v1"): string {
	const match = INLINE_RE.exec(text);
	if (!match) return text;
	const plain = decryptPayload(match[2]!, derivePackConfig(seed).key);
	if (text.startsWith("<!DOCTYPE html>")) return plain;
	const [prologue, body] = JSON.parse(plain) as [string, string];
	return prologue + SVG_OPEN + body + SVG_CLOSE;
}

/** Restore the application document from an encrypted payload file. */
export function unpackPayloadFile(file: string, seed = process.env.NEBULA_SCRUB_SEED || "nebula-static-v1"): string {
	return (JSON.parse(decryptPayloadFile(file, derivePackConfig(seed).key)) as [string, string])[1]!;
}

/**
 * Read a route document the way the browser sees it after boot: gzip members
 * are inflated and packed routes are restored to the original document.
 */
export function readRouteDocument(path: string | URL, seed?: string): string {
	const bytes = readFileSync(path);
	const text = /\.(?:svgz|svg\.gz)$/.test(String(path)) ? gunzipSync(bytes).toString("utf8") : bytes.toString("utf8");
	if (INLINE_RE.test(text)) return unpackShellText(text, seed);
	if (HTML_SHELL_RE.test(text)) {
		const payload = path instanceof URL ? new URL(PAYLOAD_FILE, path) : join(dirname(String(path)), PAYLOAD_FILE);
		return unpackPayloadFile(readFileSync(payload), seed);
	}
	return text;
}
