import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import {
	derivePackConfig,
	encryptPayload,
	decryptPayload,
	isPackedShell,
	packHtmlDocument,
	packSvgDocument,
	readRouteDocument,
	routePattern,
	runtimeSource,
	unpackShellDocument,
	unpackShellText
} from './pack.ts';

// node --import tsx --test build/pack.test.mjs

const SEED = 'pack-test-seed';
// Quoted attributes keep this document valid XHTML as well, so the same
// markup can stand in for an SVG route.
const ORIGINAL = `<!DOCTYPE html><html lang="en"><head><script>self.__ddxBase=new URL("../",location.href).href</script><meta charset="UTF-8"><meta name="viewport" content="width=device-width"><meta name="generator" content="Astro v9.9.9"><meta name="astro-view-transitions-enabled" content="true"><meta name="description" content="A sleek, tabbed web workspace."><meta name="theme-color" content="#14171f"><title>Superfission</title><link href="../nebula.css" rel="stylesheet" id="stylesheet"><link href="../_astro/app.abcd1234.js" rel="modulepreload"><script type="module" src="../_astro/app.abcd1234.js"></script></head><body class="min-h-full"><script>window.inlineRan = (window.inlineRan || 0) + 1</script><nebula-browser><div data-tabs=""><button type="button" data-action="home">Home</button><sf-ad-unit aria-label="Advertisement"><div class="sf-ad-frame"><iframe data-aa="2465870" src="//acceptable.a-ads.com/2465870/?size=Adaptive" title="Advertisement"></iframe></div></sf-ad-unit></div></nebula-browser></body></html>`;
// The compressor strips attribute quotes; the shell must read both forms.
const MINIFIED = '<!DOCTYPE html><html lang=en><head><meta charset=UTF-8><meta name=description content="A sleek, tabbed web workspace."><title>Minified</title><link href=../nebula.css rel=stylesheet id=stylesheet><script type=module src=../_astro/app.abcd1234.js></script></head><body><p>x</p></body></html>';

const svgOf = (html) => {
	// Void elements must be self-closed to be well-formed XHTML.
	const xhtml = (part) => part.replace(/<(meta|link|img|input|br|hr|source|track|wbr|area|base|col|embed|param)\b([^>]*?)(?<!\/>)(?=>)/gi, '<$1$2 />');
	const head = xhtml(/<head[^>]*>([\s\S]*?)<\/head>/.exec(html)[1]);
	const body = xhtml(/<body[^>]*>([\s\S]*?)<\/body>/.exec(html)[1]);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="position: fixed; top: 0; left: 0;">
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
};

test('payloads round-trip and are opaque base64', () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const text = 'héllo ☃ 中文 </script> ]]>';
	const payload = encryptPayload(text, config.key);
	assert.match(payload, /^[A-Za-z0-9+/]+={0,2}$/);
	assert.equal(decryptPayload(payload, config.key), text);
	assert.notEqual(payload, Buffer.from(text).toString('base64'), 'payload is keyed, not plain base64');
});

test('route pattern only matches our own route documents', () => {
	const pattern = new RegExp(routePattern(['', 'en_US', 'en_US/games', 'jp/settings/pr']));
	for (const path of ['/', '/index.html', '/en_US/', '/en_US/index.html', '/en_US/games/index.svg', '/jp/settings/pr/index.xhtml', '/pkg/dist/en_US/games/index.html']) {
		assert.ok(pattern.test(path), `matches ${path}`);
	}
	for (const path of ['/loading/index.html', '/sw.js', '/_astro/app.abcd1234.js', '/study/science/a/b/abc', '/en_USx/index.html', '/en_US/games/other.html', '/en_US/GAMES/index.html']) {
		assert.ok(!pattern.test(path), `ignores ${path}`);
	}
	// The pattern travels inside every shell: it names the locale folders
	// only, never the site's pages.
	assert.doesNotMatch(routePattern(['', 'en_US', 'en_US/games', 'jp/settings/pr', 'jp/catalog/package']), /games|settings|catalog|package/);
	assert.match(routePattern(['', 'en_US', 'jp']), /en_US\|jp/);
});

test('HTML shell hides the document, keeps page identity and restores it exactly', () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const { html: shell } = packHtmlDocument(ORIGINAL, config);
	assert.equal(unpackShellDocument(shell, config), ORIGINAL);
	assert.ok(isPackedShell(shell, config));
	assert.equal(unpackShellText(shell, SEED), ORIGINAL, 'the shell can be restored from its own marker');

	// Nothing from the real markup leaks outside the ad-unit copy.
	const live = shell.replace(/<template data-no-obfuscate>[\s\S]*?<\/template>/, '');
	for (const fragment of ['nebula-browser', 'data-action', 'sf-ad-frame', 'acceptable.a-ads.com', 'inlineRan', '__ddxBase', 'Astro v9', 'astro-view-transitions', 'nebula.css" rel', '<body class', 'min-h-full']) {
		assert.ok(!live.includes(fragment), `shell hides ${fragment}`);
	}
	// Identity a browser or a crawler reads while the page loads.
	assert.match(shell, /^<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">/);
	assert.match(shell, /<title>Superfission<\/title>/);
	assert.match(shell, /<meta name="description" content="A sleek, tabbed web workspace\.">/);
	assert.match(shell, /<meta name="theme-color" content="#14171f">/);
	assert.match(shell, /<meta name="viewport" content="width=device-width">/);
	assert.match(shell, /<link rel="preload" href="..\/nebula\.css" as="style">/);
	assert.match(shell, /<link rel="modulepreload" href="..\/_astro\/app\.abcd1234\.js">/);
	assert.match(shell, /<style>html,body\{margin:0;height:100%;background:#14171f\}<\/style>/, 'no white flash before the restore');
	// Framework and router hints stay out: a router that ever sees a shell
	// must fall back to a full navigation instead of swapping it in.
	assert.doesNotMatch(shell, /generator|astro-view-transitions/);
	// The ad network's verification crawler reads the unit from the source;
	// it is kept verbatim inside an inert template.
	const template = shell.match(/<template data-no-obfuscate>([\s\S]*?)<\/template>/);
	assert.ok(template, 'ad unit copy is present');
	assert.match(template[1], /<sf-ad-unit[\s\S]*data-aa="2465870"[\s\S]*acceptable\.a-ads\.com\/2465870\/\?size=Adaptive[\s\S]*<\/sf-ad-unit>/);
	assert.equal((shell.match(/<sf-ad-unit/g) || []).length, 1, 'ad units are not duplicated');
});

test('shell reads the compressor\'s unquoted attributes too', () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const { html: shell } = packHtmlDocument(MINIFIED, config);
	assert.doesNotMatch(packHtmlDocument(MINIFIED.replace('<title>', '<meta property="og:url" content="http://localhost:4321/en_US/">'), config).html, /localhost/, 'the dev server address is not published');
	assert.match(packHtmlDocument(MINIFIED.replace('<title>', '<meta property="og:url" content="https://example.test/en_US/">'), config).html, /property="og:url" content="https:\/\/example\.test\/en_US\/"/, 'a real og:url is kept');
	assert.equal(unpackShellDocument(shell, config), MINIFIED);
	assert.match(shell, /<html lang="en">/);
	assert.match(shell, /<meta name=description content="A sleek, tabbed web workspace\.">/, 'metas are copied verbatim');
	assert.match(shell, /<link rel="preload" href="\.\.\/nebula\.css" as="style">/);
	assert.match(shell, /<link rel="modulepreload" href="\.\.\/_astro\/app\.abcd1234\.js">/);
	assert.doesNotMatch(shell, /nebula-browser|<p>x<\/p>/);
});

test('SVG shell hides the whole route and restores it byte for byte', () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const original = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generated. -->\n' + svgOf(ORIGINAL);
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
	const source = runtimeSource(derivePackConfig(SEED, ['en_US']));
	assert.doesNotThrow(() => new Function(source));
	for (const pattern of [/\beval\b/, /\bunescape\b/, /<\/script/i, /\]\]>/, /location\.replace/, /navigate\(/, /\b__\w+\(/, /=>/]) {
		assert.doesNotMatch(source, pattern, `runtime avoids ${pattern}`);
	}
	assert.match(source, /document\.open\(\)/, 'the HTML flow restores the document through the real parser');
});

// jsdom lacks the stream APIs every current browser ships; lend it Node's.
function lendStreamApis(window) {
	window.TextDecoder = TextDecoder;
	window.DecompressionStream = DecompressionStream;
	window.Blob = Blob;
	window.Response = Response;
	window.Headers = Headers;
}

async function settle(predicate, timeout = 5000) {
	const end = Date.now() + timeout;
	while (!predicate()) {
		if (Date.now() > end) throw new Error('runtime did not finish');
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

function runtimeOf(shell) {
	const match = /<script type="module">([\s\S]*?)<\/script>/.exec(shell) || /<script><!\[CDATA\[([\s\S]*?)\]\]><\/script>/.exec(shell);
	assert.ok(match, 'shell carries its runtime');
	return match[1];
}

test('HTML runtime restores the exact document through the parser', async () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const shell = packHtmlDocument(ORIGINAL, config).html;
	const dom = new JSDOM(shell, { url: 'https://example.test/en_US/index.html', runScripts: 'outside-only' });
	const { window } = dom;
	lendStreamApis(window);
	const calls = [];
	window.document.open = () => void calls.push('open');
	window.document.write = (text) => void calls.push(['write', text]);
	window.document.close = () => void calls.push('close');
	window.eval(runtimeOf(shell));
	assert.equal(window.document.getElementById(config.marker), null, 'the payload is consumed before any waiting');
	await settle(() => calls.length === 3);
	assert.deepEqual(calls, ['open', ['write', ORIGINAL], 'close']);
	window.close();
});

test('SVG runtime rebuilds the original document and runs its script block', async () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const original = svgOf(ORIGINAL);
	const shell = packSvgDocument(original, config).html;
	const dom = new JSDOM(shell, { contentType: 'image/svg+xml', url: 'https://example.test/en_US/index.svg', runScripts: 'outside-only' });
	const { window } = dom;
	lendStreamApis(window);
	const { document } = window;
	window.eval(runtimeOf(shell));
	await settle(() => !!document.querySelector('foreignObject > body'));
	assert.equal(document.documentElement.namespaceURI, 'http://www.w3.org/2000/svg', 'the SVG root is kept');
	assert.ok(document.querySelector('svg > style'), 'the style block is restored before the content');
	assert.ok(document.querySelector('foreignObject > body'), 'the XHTML body is rebuilt');
	assert.equal(document.querySelector('button[data-action="home"]').textContent, 'Home');
	assert.equal(document.querySelector('script[type="text/plain"]'), null, 'the payload element is gone');
	// The bootstrap's own element stays; the original script block is appended after it.
	const scripts = [...document.querySelectorAll('svg > script')];
	assert.equal(scripts.length, 2, 'the bootstrap and the restored script block are the only top-level scripts');
	assert.equal(scripts[1].textContent.replace(/\s+/g, ' ').trim(), '(function() { window.booted = true; })(); ;', 'the original script block is executed verbatim');
	assert.ok(document.querySelector('svg > style').compareDocumentPosition(document.querySelector('foreignObject')) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'document order is preserved');
	window.close();
});

test('fetch wrapper hands the router restored documents and leaves everything else untouched', async () => {
	const config = derivePackConfig(SEED, ['en_US', 'en_US/games', 'en_US/settings/pr', 'jp']);
	const htmlShell = packHtmlDocument(ORIGINAL, config).html;
	const svg = svgOf(ORIGINAL);
	const svgShell = packSvgDocument(svg, config).html;
	const dom = new JSDOM(htmlShell, { url: 'https://example.test/en_US/index.html', runScripts: 'outside-only' });
	const { window } = dom;
	lendStreamApis(window);
	const restore = () => {};
	window.document.open = restore;
	window.document.write = restore;
	window.document.close = restore;
	window.Response = Response;
	window.Headers = Headers;
	const plain = new Response('<!DOCTYPE html><html><body>plain</body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
	const article = new Response('<!DOCTYPE html><html><body>article</body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
	const served = {
		// A fresh response per request, like the network would give.
		'/en_US/index.html': () => new Response(htmlShell, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': String(htmlShell.length) } }),
		'/en_US/games/index.svg': new Response(svgShell, { headers: { 'content-type': 'image/svg+xml' } }),
		'/en_US/settings/pr/index.xhtml': new Response(svgShell, { headers: { 'content-type': 'application/xhtml+xml' } }),
		'/jp/index.html': plain,
		'/articles/index.html': article
	};
	const requested = [];
	window.fetch = (input, init) => {
		const path = new URL(String(input), 'https://example.test').pathname;
		requested.push([path, init?.method ?? 'GET']);
		const target = served[path];
		return Promise.resolve(typeof target === 'function' ? target() : target ?? new Response('nope', { status: 404, headers: { 'content-type': 'text/html' } }));
	};
	window.eval(runtimeOf(htmlShell));
	assert.doesNotMatch(String(window.fetch), /\[native code\]/);

	const html = await window.fetch('/en_US/index.html');
	assert.equal(await html.text(), ORIGINAL, 'HTML routes are restored for the router');
	assert.equal(html.headers.get('content-type'), 'text/html; charset=utf-8');
	assert.equal(html.headers.get('content-length'), null, 'the shell length no longer describes the body');
	assert.equal(html.status, 200);

	const route = await window.fetch('/en_US/games/index.svg');
	assert.equal(await route.text(), svg, 'SVG routes are rebuilt from the shell');
	const xhtml = await window.fetch('/en_US/settings/pr/index.xhtml');
	assert.equal(await xhtml.text(), svg);

	assert.equal(await window.fetch('/jp/index.html'), plain, 'a route that is not a shell is returned as is');
	assert.equal(await window.fetch('/articles/index.html'), article, 'other pages are never read or rebuilt');
	const post = await window.fetch('/en_US/index.html', { method: 'POST', body: 'x' });
	assert.equal(await post.text(), htmlShell, 'only GET requests are inspected');
	assert.deepEqual(requested, [
		['/en_US/index.html', 'GET'],
		['/en_US/games/index.svg', 'GET'],
		['/en_US/settings/pr/index.xhtml', 'GET'],
		['/jp/index.html', 'GET'],
		['/articles/index.html', 'GET'],
		['/en_US/index.html', 'POST']
	], 'every request reaches the network exactly once');
	window.close();
});

test('readRouteDocument returns what the browser restores', () => {
	const config = derivePackConfig(SEED, ['en_US']);
	const shell = packHtmlDocument(ORIGINAL, config).html;
	assert.throws(() => unpackShellText(shell, 'another-seed'), 'the payload is keyed');
	// Neither plain base64 nor gzip is recognizable in the shipped bytes.
	const raw = Buffer.from(/id="p-[0-9a-f]{8}">([A-Za-z0-9+/=]+)</.exec(shell)[1], 'base64');
	assert.notEqual(raw.subarray(0, 2).toString('hex'), '1f8b', 'no gzip signature');
	assert.ok(!raw.includes('nebula-browser') && !raw.includes('<html'), 'no readable markup');
	assert.ok(raw.length < ORIGINAL.length, 'the payload is smaller than the markup it carries');
	assert.equal(unpackShellText('<html>plain</html>', SEED), '<html>plain</html>');
	assert.ok(readRouteDocument(new URL('../dist/robots.txt', import.meta.url)).length > 0, 'plain files are read as is');
	const svg = svgOf(ORIGINAL);
	const config2 = derivePackConfig(SEED, ['en_US']);
	const packed = packSvgDocument(svg, config2).html;
	const target = new URL('./.pack-roundtrip.svgz', import.meta.url);
	writeFileSync(target, gzipSync(Buffer.from(packed, 'utf8')));
	try {
		assert.equal(readRouteDocument(target, SEED), svg, 'compressed shells are inflated and restored');
	} finally {
		rmSync(target, { force: true });
	}
});
