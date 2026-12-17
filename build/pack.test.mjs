import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';
import {
	BOT_PATTERN_SOURCE,
	derivePackConfig,
	decryptPayload,
	decryptPayloadFile,
	encryptPayload,
	encryptPayloadFile,
	isHtmlShell,
	isPackedShell,
	packHtmlDocument,
	packSvgDocument,
	PAYLOAD_FILE,
	readRouteDocument,
	routePattern,
	runtimeSource,
	unpackPayloadFile,
	unpackShellDocument,
	unpackShellText
} from './pack.ts';
import { routeLink, renderDecoyPage, SITE_NAME } from './decoy.ts';

// node --import tsx --test build/pack.test.mjs

const SEED = 'pack-test-seed';
const ROUTES = ['', 'en_US', 'en_US/ai', 'en_US/games', 'jp'];
const USER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const CRAWLER = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
// Quoted attributes keep this document valid XHTML as well, so the same
// markup can stand in for an SVG route.
const ORIGINAL = `<!DOCTYPE html><html lang="en"><head><script>self.__ddxBase=new URL("../",location.href).href</script><meta charset="UTF-8"><meta name="viewport" content="width=device-width"><meta name="generator" content="Astro v9.9.9"><meta name="astro-view-transitions-enabled" content="true"><meta name="description" content="A sleek, tabbed web workspace."><meta name="theme-color" content="#14171f"><title>Superfission</title><link href="../nebula.css" rel="stylesheet" id="stylesheet"><link href="../_astro/app.abcd1234.js" rel="modulepreload"><script type="module" src="../_astro/app.abcd1234.js"></script></head><body class="min-h-full"><script>window.inlineRan = (window.inlineRan || 0) + 1</script><nebula-browser><div data-tabs=""><button type="button" data-action="home" title="Cloak tab">Home</button><a href="./en_US/games/index.html">Games</a></div><sf-ad-unit aria-label="Advertisement"><div class="sf-ad-frame"><iframe data-aa="2465870" src="//acceptable.a-ads.com/2465870/?size=Adaptive" title="Advertisement"></iframe></div></sf-ad-unit></nebula-browser><img src="./cloaks/google.png" alt=""></body></html>`;
// The compressor strips attribute quotes; the packer must read both forms.
const MINIFIED = '<!DOCTYPE html><html lang=en><head><meta charset=UTF-8><meta name=description content="A sleek, tabbed web workspace."><title>Minified</title><link href=../nebula.css rel=stylesheet id=stylesheet><script type=module src=../_astro/app.abcd1234.js></script></head><body><p>x</p></body></html>';

const packHtml = (html = ORIGINAL, route = 'en_US/ai') => {
	const config = derivePackConfig(SEED, ROUTES);
	const result = packHtmlDocument(html, config, { route, routes: ROUTES });
	return { ...result, config };
};

test('payloads round-trip and are opaque base64', () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const text = 'héllo ☃ 中文 </script> ]]>';
	const payload = encryptPayload(text, config.key);
	assert.match(payload, /^[A-Za-z0-9+/]+={0,2}$/);
	assert.equal(decryptPayload(payload, config.key), text);
	assert.notEqual(payload, Buffer.from(text).toString('base64'), 'payload is keyed, not plain base64');
	const file = encryptPayloadFile(text, config.key);
	assert.deepEqual(Object.keys(JSON.parse(file)), ['d'], 'the payload file is a plain JSON document');
	assert.equal(decryptPayloadFile(file, config.key), text);
});

test('route pattern only matches our own route documents and names no pages', () => {
	const pattern = new RegExp(routePattern(['', 'en_US', 'en_US/games', 'jp/settings/pr']));
	for (const path of ['/', '/index.html', '/en_US/', '/en_US/index.html', '/en_US/games/index.svg', '/jp/settings/pr/index.xhtml', '/pkg/dist/en_US/games/index.html']) {
		assert.ok(pattern.test(path), `matches ${path}`);
	}
	for (const path of ['/loading/index.html', '/sw.js', '/_astro/app.abcd1234.js', '/study/science/a/b/abc', '/en_USx/index.html', '/en_US/games/other.html', '/en_US/GAMES/index.html']) {
		assert.ok(!pattern.test(path), `ignores ${path}`);
	}
	// The pattern travels inside every page: it names the locale folders
	// only, never the site's pages.
	assert.doesNotMatch(routePattern(['', 'en_US', 'en_US/games', 'jp/settings/pr', 'jp/catalog/package']), /games|settings|catalog|package/);
	assert.match(routePattern(['', 'en_US', 'jp']), /en_US\|jp/);
});

test('an HTML route ships as a static blog page plus an encrypted payload file', () => {
	const { shell, payload, config } = packHtml();
	assert.equal(unpackPayloadFile(payload, SEED), ORIGINAL, 'the payload restores the application document exactly');
	assert.ok(isHtmlShell(shell));
	assert.ok(!isPackedShell(shell, config), 'no inline payload travels in the page');

	// The page is a complete article: nothing of the application is in it.
	const visible = shell.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, '');
	for (const fragment of ['nebula-browser', 'data-action', 'sf-ad-frame', 'nebula.css" rel', 'inlineRan', '__ddxBase', 'Astro v9', 'astro-view-transitions', '<body class', 'Superfission', 'Cloak tab', 'href="./en_US/games/index.html"']) {
		assert.ok(!visible.includes(fragment), `the page does not expose ${fragment}`);
	}
	assert.match(shell, /^<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>[^<]+ — Margin of Error<\/title>/);
	assert.match(shell, /<meta name="description" content="[^"]{40,}">/);
	assert.match(shell, /<meta name="robots" content="index, follow">/);
	assert.match(shell, /<meta property="og:type" content="article">/);
	assert.match(shell, /<article class="post">[\s\S]*?<h1>[^<]+<\/h1>/);
	assert.match(shell, /<nav aria-label="Sections">[\s\S]*?<\/nav>/, 'section navigation');
	assert.match(shell, /<aside class="side">[\s\S]*?<h2>Related<\/h2>/, 'related posts');
	assert.match(shell, /<footer class="site-foot">/);
	// Every internal link points at a real route of this site.
	const links = [...shell.matchAll(/href="([^"]+)"/g)].map(([, href]) => href).filter((href) => /index\.html$/.test(href));
	assert.ok(links.length >= 8);
	for (const href of links) {
		const target = ROUTES.find((route) => routeLink('en_US/ai', route) === href);
		assert.ok(target !== undefined, `${href} resolves to a route`);
	}
	assert.equal(routeLink('en_US/settings/pr', ''), '../../../index.html');
	assert.equal(routeLink('', 'en_US/ai'), 'en_US/ai/index.html');
	assert.equal(routeLink('en_US/ai', 'en_US/browser'), '../browser/index.html');

	// The same ad unit as the application, complete and lazy.
	const frames = shell.match(/<iframe\b[^>]*><\/iframe>/g) ?? [];
	assert.equal(frames.length, 2, 'one ad beside the article and one inside it');
	for (const frame of frames) {
		assert.match(frame, /data-aa="2465870"/);
		assert.match(frame, /src="\/\/acceptable\.a-ads\.com\/2465870\/\?size=Adaptive"/);
		assert.match(frame, / loading="lazy"><\/iframe>$/, 'closed, so nothing after it is swallowed');
	}
	assert.ok(!shell.includes('rel="preload" href="' + PAYLOAD_FILE), 'crawlers are not pointed at the payload');

	// A browser hides the page in the first line and preloads the application.
	assert.match(shell, /<script>document\.documentElement\.classList\.add\("js"\)<\/script><\/head>/);
	assert.match(shell, /\.js \.site-head,\.js \.layout,\.js \.site-foot,\.js \.skip\{display:none\}/);
	assert.match(shell, /<link rel="preload" href="\.\.\/nebula\.css" as="style">/);
	assert.match(shell, /<link rel="modulepreload" href="\.\.\/_astro\/app\.abcd1234\.js">/);
	assert.match(shell, /<link rel="icon" href="data:image\/svg\+xml,/, 'the page shows its own icon');
	assert.doesNotMatch(shell, /generator|astro-view-transitions|name="theme-color" content="(?!#14171f)/);
});

test('the site root is the blog index and lists the other pages', () => {
	const { shell } = packHtml(ORIGINAL, '');
	assert.match(shell, /<meta property="og:type" content="website">/);
	assert.match(shell, /<h1>Margin of Error<\/h1>/);
	assert.match(shell, /<h2>Recent articles<\/h2>/);
	assert.ok((shell.match(/class="cards"/) || []).length === 1);
	assert.ok(!/<article class="post">[\s\S]*?<h1>Margin of Error<\/h1>[\s\S]*?<div class="ad" data-ad="mid">/.test(shell), 'the index has no mid-article slot');
});

test('the static page reads the compressor\'s unquoted attributes', () => {
	const { shell, payload } = packHtml(MINIFIED);
	assert.equal(unpackPayloadFile(payload, SEED), MINIFIED);
	assert.match(shell, /<link rel="preload" href="\.\.\/nebula\.css" as="style">/);
	assert.match(shell, /<link rel="modulepreload" href="\.\.\/_astro\/app\.abcd1234\.js">/);
	// Without an ad unit in the application there is no ad on the page either.
	assert.equal((shell.match(/<iframe\b/g) || []).length, 0);
	assert.doesNotMatch(shell, /nebula-browser|<p>x<\/p>|Minified" rel/);
});

test('SVG shell hides the whole route and restores it byte for byte', () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const xhtml = (part) => part.replace(/<(meta|link|img|input|br|hr|source|track|wbr|area|base|col|embed|param)\b([^>]*?)(?<!\/>)(?=>)/gi, '<$1$2 />');
	const head = xhtml(/<head[^>]*>([\s\S]*?)<\/head>/.exec(ORIGINAL)[1]);
	const body = xhtml(/<body[^>]*>([\s\S]*?)<\/body>/.exec(ORIGINAL)[1]);
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="position: fixed; top: 0; left: 0;">
  <style><![CDATA[nebula-browser{display:block}]]></style>
  <foreignObject x="0" y="0" width="100%" height="100%">
    <body xmlns="http://www.w3.org/1999/xhtml" class="min-h-full">
      ${head}
      ${body}
    </body>
  </foreignObject>
  <script><![CDATA[
(function() { window.booted = true; })();
  ]]></script>
</svg>`;
	const original = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generated. -->\n' + svg;
	const { html: shell } = packSvgDocument(original, config);
	assert.equal(unpackShellDocument(shell, config), original);
	for (const fragment of ['foreignObject', '1999/xhtml', 'nebula-browser', '<style', 'booted', 'Generated']) {
		assert.ok(!shell.includes(fragment), `SVG shell hides ${fragment}`);
	}
	assert.match(shell, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="100%" height="100%" style="position: fixed; top: 0; left: 0;">/);
	assert.match(shell, /<desc id="p-[0-9a-f]{8}">[A-Za-z0-9+/=]+<\/desc><script><!\[CDATA\[/);
	assert.ok(shell.endsWith(']]></script></svg>'));
});

test('shell runtime is plain, self-contained JavaScript', () => {
	const source = runtimeSource(derivePackConfig(SEED, ROUTES));
	assert.doesNotThrow(() => new Function(source));
	for (const pattern of [/\beval\b/, /\bunescape\b/, /<\/script/i, /\]\]>/, /location\.replace/, /navigate\(/, /\b__\w+\(/, /=>/]) {
		assert.doesNotMatch(source, pattern, `runtime avoids ${pattern}`);
	}
	assert.match(source, /document\.open\(\)/, 'the HTML flow restores the document through the real parser');
	// The crawler list is not readable in the page.
	assert.doesNotMatch(source, /spider|headless|googlebot|crawl/i);
	assert.ok(BOT_PATTERN_SOURCE.length > 100);
});

function runtimeOf(shell) {
	const match = /<script type="module">([\s\S]*?)<\/script>/.exec(shell) || /<script><!\[CDATA\[([\s\S]*?)\]\]><\/script>/.exec(shell);
	assert.ok(match, 'shell carries its runtime');
	return match[1];
}

// jsdom lacks the stream APIs every current browser ships; lend it Node's.
function lendStreamApis(window) {
	window.TextDecoder = TextDecoder;
	window.DecompressionStream = DecompressionStream;
	window.Blob = Blob;
	window.Response = Response;
	window.Headers = Headers;
}

// jsdom's constructor ignores the userAgent option, so the page's navigator
// is given the requested identity directly.
function open(shell, url, agent) {
	const dom = new JSDOM(shell, { url, runScripts: 'outside-only' });
	Object.defineProperty(dom.window.navigator, 'userAgent', { configurable: true, value: agent });
	return dom;
}

async function settle(predicate, timeout = 5000) {
	const end = Date.now() + timeout;
	while (!predicate()) {
		if (Date.now() > end) throw new Error('runtime did not finish');
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

function servePayload(dom, payload, requested) {
	const { window } = dom;
	lendStreamApis(window);
	window.fetch = (input, init) => {
		const url = new URL(String(input), 'https://example.test');
		requested.push(url.pathname);
		return Promise.resolve(url.pathname.endsWith('/' + PAYLOAD_FILE) ? new Response(payload, { headers: { 'content-type': 'application/json' } }) : new Response('nope', { status: 404 }));
	};
}

test('a browser hides the static page and restores the application from the payload file', async () => {
	const { shell, payload, config } = packHtml();
	const dom = open(shell, 'https://example.test/en_US/ai/index.html', USER);
	const { window } = dom;
	const calls = [];
	const requested = [];
	servePayload(dom, payload, requested);
	window.document.open = () => void calls.push('open');
	window.document.write = (text) => void calls.push(['write', text]);
	window.document.close = () => void calls.push('close');
	// The one-line head script ran during parsing in a real browser.
	window.document.documentElement.classList.add('js');
	window.eval(runtimeOf(shell));
	assert.ok(window.document.documentElement.classList.contains('js'), 'the static page stays hidden while the application loads');
	await settle(() => calls.length === 3);
	assert.deepEqual(requested, ['/en_US/ai/' + PAYLOAD_FILE], 'only the payload file is requested');
	assert.deepEqual(calls, ['open', ['write', ORIGINAL], 'close']);
	assert.equal(window.document.title, 'Superfission', 'the real page title travels inside the payload');
	window.close();
});

test('a directory address resolves the payload beside the page', async () => {
	const { shell, payload } = packHtml();
	const dom = open(shell, 'https://example.test/en_US/ai/', USER);
	const requested = [];
	servePayload(dom, payload, requested);
	const restored = [];
	dom.window.document.open = dom.window.document.close = () => {};
	dom.window.document.write = (text) => void restored.push(text);
	dom.window.eval(runtimeOf(shell));
	await settle(() => restored.length === 1);
	assert.deepEqual(requested, ['/en_US/ai/' + PAYLOAD_FILE]);
	assert.equal(restored[0], ORIGINAL);
	dom.window.close();
});

test('a crawler is left on the static page and never loads the application', async () => {
	for (const agent of [CRAWLER, 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Pinterestbot/1.0; +https://www.pinterest.com/bot.html', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/126.0 Safari/537.36']) {
		const { shell, payload } = packHtml();
		const dom = open(shell, 'https://example.test/en_US/ai/', agent);
		const requested = [];
		servePayload(dom, payload, requested);
		const written = [];
		dom.window.document.write = (text) => void written.push(text);
		dom.window.document.documentElement.classList.add('js');
		dom.window.eval(runtimeOf(shell));
		await new Promise((resolve) => setTimeout(resolve, 30));
		assert.equal(dom.window.document.documentElement.classList.contains('js'), false, `${agent.slice(0, 40)}: the static page is shown`);
		assert.deepEqual(requested, [], `${agent.slice(0, 40)}: nothing is fetched`);
		assert.deepEqual(written, [], `${agent.slice(0, 40)}: the document is not replaced`);
		assert.match(dom.window.document.documentElement.outerHTML, /<h1>[^<]+<\/h1>/);
		dom.window.close();
	}
	// In-app browsers used by people are not mistaken for crawlers.
	for (const agent of [USER, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FB4A;FBAV/456.0.0.44.85;FBBV/587327647;FBDV/iPhone14,3;FBMD/iPhone;FBSN/iOS;FBSV/17.0;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]', 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36 WhatsApp/2.24.12.21 A', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 YaBrowser/7.1/Mozilla/5.0']) {
		assert.ok(!new RegExp(BOT_PATTERN_SOURCE, 'i').test(agent), `not a crawler: ${agent.slice(0, 60)}`);
	}
});

test('a missing payload shows a plain error instead of the static page', async () => {
	const { shell } = packHtml();
	const dom = open(shell, 'https://example.test/en_US/ai/', USER);
	const requested = [];
	lendStreamApis(dom.window);
	dom.window.fetch = (input) => {
		requested.push(String(input));
		return Promise.resolve(new Response('missing', { status: 404 }));
	};
	const written = [];
	dom.window.document.open = dom.window.document.close = () => {};
	dom.window.document.write = (text) => void written.push(text);
	dom.window.eval(runtimeOf(shell));
	await settle(() => written.length === 1);
	assert.match(written[0], /This page could not be started\. Please reload it\./);
	assert.ok(!written[0].includes('<article'), 'the static page is not passed off as the application');
	dom.window.close();
});

test('SVG runtime rebuilds the original document and runs its script block', async () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const xhtml = (part) => part.replace(/<(meta|link|img|input|br|hr|source|track|wbr|area|base|col|embed|param)\b([^>]*?)(?<!\/>)(?=>)/gi, '<$1$2 />');
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="position: fixed; top: 0; left: 0;">
  <style><![CDATA[nebula-browser{display:block}]]></style>
  <foreignObject x="0" y="0" width="100%" height="100%">
    <body xmlns="http://www.w3.org/1999/xhtml" class="min-h-full">
      ${xhtml(/<head[^>]*>([\s\S]*?)<\/head>/.exec(ORIGINAL)[1])}
      ${xhtml(/<body[^>]*>([\s\S]*?)<\/body>/.exec(ORIGINAL)[1])}
    </body>
  </foreignObject>
  <script><![CDATA[
(function() { window.booted = true; })();
  ]]></script>
</svg>`;
	const shell = packSvgDocument(svg, config).html;
	const dom = new JSDOM(shell, { contentType: 'image/svg+xml', url: 'https://example.test/en_US/index.svg', runScripts: 'outside-only', userAgent: USER });
	const { window } = dom;
	lendStreamApis(window);
	const { document } = window;
	window.eval(runtimeOf(shell));
	await settle(() => !!document.querySelector('foreignObject > body'));
	assert.equal(document.documentElement.namespaceURI, 'http://www.w3.org/2000/svg', 'the SVG root is kept');
	assert.ok(document.querySelector('svg > style'), 'the style block is restored before the content');
	assert.equal(document.querySelector('button[data-action="home"]').textContent, 'Home');
	assert.equal(document.querySelector('desc[id^="p-"]'), null, 'the payload element is gone');
	// The bootstrap's own element stays; the original script block is appended after it.
	const scripts = [...document.querySelectorAll('svg > script')];
	assert.equal(scripts.length, 2, 'the bootstrap and the restored script block are the only top-level scripts');
	assert.equal(scripts[1].textContent.replace(/\s+/g, ' ').trim(), '(function() { window.booted = true; })(); ;', 'the original script block is executed verbatim');
	assert.ok(document.querySelector('svg > style').compareDocumentPosition(document.querySelector('foreignObject')) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'document order is preserved');
	window.close();
});

test('fetch wrapper hands the router restored pages and leaves everything else untouched', async () => {
	const config = derivePackConfig(SEED, ['en_US', 'en_US/games', 'en_US/settings/pr', 'jp']);
	const htmlShell = packHtmlDocument(ORIGINAL, config, { route: 'en_US', routes: ROUTES }).shell;
	const payload = packHtmlDocument(ORIGINAL, config, { route: 'en_US', routes: ROUTES }).payload;
	const xhtml = (part) => part.replace(/<(meta|link|img|input|br|hr|source|track|wbr|area|base|col|embed|param)\b([^>]*?)(?<!\/>)(?=>)/gi, '<$1$2 />');
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="position: fixed; top: 0; left: 0;">
  <style><![CDATA[nebula-browser{display:block}]]></style>
  <foreignObject x="0" y="0" width="100%" height="100%">
    <body xmlns="http://www.w3.org/1999/xhtml" class="min-h-full">
      ${xhtml(/<head[^>]*>([\s\S]*?)<\/head>/.exec(ORIGINAL)[1])}
      ${xhtml(/<body[^>]*>([\s\S]*?)<\/body>/.exec(ORIGINAL)[1])}
    </body>
  </foreignObject>
  <script><![CDATA[
(function() { window.booted = true; })();
  ]]></script>
</svg>`;
	const svgShell = packSvgDocument(svg, config).html;
	const dom = open(htmlShell, 'https://example.test/en_US/index.html', USER);
	const { window } = dom;
	lendStreamApis(window);
	window.document.open = window.document.write = window.document.close = () => {};
	const plain = new Response('<!DOCTYPE html><html><body>plain</body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
	const article = new Response('<!DOCTYPE html><html><body>article</body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
	const served = {
		'/en_US/page.json': () => new Response(payload, { headers: { 'content-type': 'application/json' } }),
		'/en_US/games/page.json': () => new Response(payload, { headers: { 'content-type': 'application/json' } }),
		'/en_US/settings/pr/page.json': () => new Response(payload, { headers: { 'content-type': 'application/json' } }),
		'/pkg/en_US/page.json': () => new Response(payload, { headers: { 'content-type': 'application/json' } }),
		'/en_US/games/index.svg': () => new Response(svgShell, { headers: { 'content-type': 'image/svg+xml' } }),
		'/en_US/settings/pr/index.xhtml': () => new Response(svgShell, { headers: { 'content-type': 'application/xhtml+xml' } }),
		'/articles/index.html': article
	};
	const requested = [];
	window.fetch = (input, init) => {
		const url = new URL(String(input), 'https://example.test');
		requested.push([url.pathname, init?.method ?? 'GET']);
		const target = served[url.pathname];
		return Promise.resolve(typeof target === 'function' ? target() : target ?? new Response('nope', { status: 404, headers: { 'content-type': 'text/html' } }));
	};
	window.eval(runtimeOf(htmlShell));
	assert.doesNotMatch(String(window.fetch), /\[native code\]/);

	const html = await window.fetch('/en_US/index.html');
	assert.equal(await html.text(), ORIGINAL, 'HTML routes are restored for the router');
	assert.match(html.headers.get('content-type'), /^text\/html/);
	assert.equal(html.status, 200);
	assert.equal(await (await window.fetch('/en_US/')).text(), ORIGINAL, 'directory addresses work');
	assert.equal(await (await window.fetch('/pkg/en_US/index.html')).text(), ORIGINAL, 'a rehost prefix works');
	assert.ok(!requested.some(([path]) => /index\.html$/.test(path) && path !== '/articles/index.html'), 'the static page itself is never fetched for a route');
	// The first request is the page restoring itself; the rest belong to the wrapper.
	assert.deepEqual(requested.slice(0, 4).map(([path]) => path), ['/en_US/page.json', '/en_US/page.json', '/en_US/page.json', '/pkg/en_US/page.json']);

	const route = await window.fetch('/en_US/games/index.svg');
	assert.equal(await route.text(), svg, 'SVG routes are rebuilt from their inline payload');
	const xhtmlRoute = await window.fetch('/en_US/settings/pr/index.xhtml');
	assert.equal(await xhtmlRoute.text(), svg);

	await assert.rejects(window.fetch('/jp/index.html'), /page/, 'a route without its payload file fails instead of returning the static page');
	assert.equal(await window.fetch('/articles/index.html'), article, 'other pages are never read or rebuilt');
	const post = await window.fetch('/en_US/index.html', { method: 'POST', body: 'x' });
	assert.equal(post.status, 404, 'only GET requests are inspected');
	assert.equal(requested.filter(([path]) => path === '/articles/index.html').length, 1, 'every other request reaches the network exactly once');
	window.close();
});

test('readRouteDocument returns what the browser restores', async () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const { shell, payload } = packHtml();
	assert.equal(unpackShellText(shell, SEED), shell, 'an HTML page carries no inline payload');
	assert.equal(unpackShellText('<html>plain</html>', SEED), '<html>plain</html>');
	const dir = await mkdtemp(join(tmpdir(), 'pack-read-'));
	try {
		await mkdir(join(dir, 'en_US'), { recursive: true });
		await writeFile(join(dir, 'en_US', 'index.html'), shell);
		await writeFile(join(dir, 'en_US', PAYLOAD_FILE), payload);
		assert.equal(readRouteDocument(join(dir, 'en_US', 'index.html'), SEED), ORIGINAL, 'the application is read back from its payload');
		assert.equal(readRouteDocument(join(dir, 'en_US', PAYLOAD_FILE), SEED).slice(0, 2), '{"', 'other files are read as is');
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="position: fixed; top: 0; left: 0;"><foreignObject x="0" y="0" width="100%" height="100%"><body xmlns="http://www.w3.org/1999/xhtml"><p id="x">hi</p></body></foreignObject><script><![CDATA[window.booted = true;]]></script></svg>`;
		const packed = packSvgDocument(svg, config).html;
		const target = join(dir, 'route.svgz');
		writeFileSync(target, gzipSync(Buffer.from(packed, 'utf8')));
		try {
			assert.equal(readRouteDocument(target, SEED), svg, 'compressed SVG shells are inflated and restored');
		} finally {
			rmSync(target, { force: true });
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the static page renders without JavaScript and shows its ads', () => {
	const html = renderDecoyPage({ route: 'jp/settings/pr', routes: ['en_US/ai', 'en_US/browser', 'jp/settings/pr'], ad: '<iframe data-aa="1" src="//ad.example/?size=Adaptive" loading="lazy"></iframe>', preloads: '', runtime: '' });
	const dom = new JSDOM(html);
	const { document } = dom.window;
	try {
		assert.equal(document.querySelectorAll('iframe[data-aa]').length, 2);
		assert.ok(document.querySelector('article.post h1').textContent.length > 10);
		assert.ok(document.querySelector('a.brand').textContent === SITE_NAME);
		assert.ok(document.querySelector('.layout').textContent.includes('the'), 'the article text is real content');
		assert.equal(document.scripts.length, 2, 'the one-line hiding script and the bootstrap');
		assert.equal(document.scripts[0].textContent, 'document.documentElement.classList.add("js")');
	} finally {
		dom.window.close();
	}
});
