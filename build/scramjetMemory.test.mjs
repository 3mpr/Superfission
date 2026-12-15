import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { scramjetPath } from '@mercuryworkshop/scramjet/path';
import { JSDOM } from 'jsdom';
import { decodeProxiedTargetUrl, encodeProxiedTargetUrl } from '../src/utils/siteCompat/social.ts';
import { limitRewriterMemory } from './scramjetMemory.ts';

// Exercise the copy transform locally, or the actual (possibly renamed and
// compressed) JS/Wasm pair in the server client tree or static distribution.
const dist = process.env.ASSET_DIST || process.env.STATIC_DIST;
function runtimePath() {
	if (!dist) return join(scramjetPath, 'scramjet');
	const pairs = globSync('*/*.wasm', { cwd: dist })
		.map(path => join(dist, path.slice(0, -5)))
		.filter(path => existsSync(`${path}.js`));
	assert.equal(pairs.length, 1, 'expected one standalone JS/Wasm runtime pair');
	return pairs[0];
}

const path = runtimePath();
const source = readFileSync(`${path}.js`, 'utf8');
const runtimeSource = dist ? source : limitRewriterMemory(source);
assert.doesNotMatch(runtimeSource, /\(\?i:url\)/, 'the shipped browser bundle must parse on the supported Node 22 runtime');
const script = new vm.Script(runtimeSource);
const wasm = readFileSync(`${path}.wasm`);
const MiB = 1024 * 1024;

function loadRuntime() {
	const self = {};
	const state = { instances: 0, compilations: 0 };
	script.runInNewContext({
		self, URL, URLSearchParams, Headers, Request, Response, ReadableStream, TextEncoder, TextDecoder,
		performance, crypto, EventTarget, Event, atob, btoa, WebSocket: class {},
		fetch: () => assert.fail('the rewriter must reuse the loaded Wasm'),
		WebAssembly: {
			Module: class extends WebAssembly.Module {
				constructor(bytes) {
					super(bytes);
					state.compilations++;
				}
			},
			Instance: class extends WebAssembly.Instance {
				constructor(module, imports) {
					super(module, imports);
					state.instances++;
					state.memory = this.exports.memory;
				}
			}
		}
	});
	const api = Object.values(self).find(value => value.rewriteJsInner);
	api.setWasm(wasm);
	const base = new URL('https://example.test/app.js');
	const context = {
		config: api.defaultConfig,
		prefix: new URL('https://proxy.test/frame/'),
		interface: { codecEncode: encodeURIComponent }
	};
	// Use the inner API: rewriteJs can silently return its input on failure.
	const rewrite = (input, module = false) =>
		api.rewriteJsInner(input, base.href, context, { base, origin: base }, module);
	return { state, context, rewrite, api, meta: { base, origin: base } };
}

test('DuckDuckGo GET forms keep chat fields, repeats and escaping through the canonical redirect', async () => {
	const { api, context } = loadRuntime();
	context.interface.codecEncode = value => encodeProxiedTargetUrl('', value);
	context.interface.codecDecode = value => value && decodeProxiedTargetUrl(context.prefix.href + value);
	const Handler = Object.values(api).find(value => value?.prototype?.handleFetch);
	const handler = new Handler({ context, transport: null });
	const action = 'https://duckduckgo.com/?ia=web&other=kept';
	const rawUrl = new URL(encodeProxiedTargetUrl(context.prefix.href, action));
	rawUrl.search = '?%24io=https%3A%2F%2Fduckduckgo.com&ia=chat&duckai=1&home=1&prompt=1&q=hello+%2B+%E9%9B%AA&x=1&x=2';
	const response = await handler.handleFetch({ rawUrl, rawDestination: 'iframe', method: 'GET' });
	assert.equal(response.status, 307);
	const target = decodeProxiedTargetUrl(response.headers.get('location'));
	assert.equal(target, 'https://duckduckgo.com/?other=kept&ia=chat&duckai=1&home=1&prompt=1&q=hello+%2B+%E9%9B%AA&x=1&x=2');
});

test('native GET submissions replace the action query, including when all fields are empty', async () => {
	const { api, context } = loadRuntime();
	context.interface.codecDecode = decodeURIComponent;
	const Handler = Object.values(api).find(value => value?.prototype?.handleFetch);
	const handler = new Handler({ context, transport: null });
	const action = context.prefix.href + encodeURIComponent('https://forms.test/find?old=1&q=before');
	for (const [search, expected] of [['?x=1&x=2&q=a+%2B+%E9%9B%AA', '?x=1&x=2&q=a+%2B+%E9%9B%AA'], ['?', '']]) {
		const response = await handler.handleFetch({ rawUrl: new URL(action + search), rawDestination: 'iframe', method: 'GET' });
		assert.equal(response.status, 307);
		assert.equal(api.unrewriteUrl(response.headers.get('location'), context), 'https://forms.test/find' + expected);
	}
});

test('trailing scripts on DuckDuckGo do not push injected scripts ahead of the doctype', () => {
	const { api, context } = loadRuntime();
	const Handler = Object.values(api).find(value => value?.prototype?.handleFetch);
	new Handler({ context, transport: null });
	context.interface.getInjectScripts = (_meta, _handler, _html, script) => [script('/injected.js')];
	const base = new URL('https://duckduckgo.com/?ia=chat');
	const input = '<!doctype html><html><head><title>Duck</title></head><body></body></html><script src="/late.js"></script>';
	const result = api.rewriteHtml(input, context, { base, origin: base }, { loadScripts: true, inline: false, source: base.href });
	const dom = new JSDOM(result);
	assert.equal(dom.window.document.compatMode, 'CSS1Compat');
	assert.equal(dom.window.document.head.firstElementChild.getAttribute('src'), '/injected.js');
	assert.equal(dom.window.document.scripts.length, 2);
	dom.window.close();
});

test('Duck.ai srcdoc fragments keep their doctype and run the injected script first', () => {
	const { api, context } = loadRuntime();
	const Handler = Object.values(api).find(value => value?.prototype?.handleFetch);
	new Handler({ context, transport: null });
	context.interface.getInjectScripts = (_meta, _handler, _html, script) => [script('/injected.js')];
	const base = new URL('https://duck.ai/');
	const input = '<!doctype html><!-- frame --><script src="/app.js"></script>';
	const result = api.rewriteHtml(input, context, { base, origin: base }, { loadScripts: true, inline: true, source: base.href });
	const dom = new JSDOM(result);
	assert.equal(dom.window.document.compatMode, 'CSS1Compat');
	assert.equal(dom.window.document.scripts[0].getAttribute('src'), '/injected.js');
	assert.equal(dom.window.document.scripts.length, 2);
	dom.window.close();
});

// Grow real linear memory to exact page boundaries without a huge JS fixture.
function growTo(memory, bytes) {
	memory.grow((bytes - memory.buffer.byteLength) / 65536);
}

// Install the distributed client's real DOM hooks in an isolated realm. JSDOM
// doesn't select media resources, so simulate only the native currentSrc read.
function loadPage(t, page, beforeHook) {
	const prefix = new URL('https://proxy.test/frame/');
	const encode = url => encodeProxiedTargetUrl('', url);
	const dom = new JSDOM('', { url: prefix.href + encode(page), runScripts: 'outside-only' });
	const { window } = dom;
	t.after(() => window.close());
	const attr = window.Element.prototype.getAttribute;
	const data = Object.getOwnPropertyDescriptor(window.CharacterData.prototype, 'data').get;
	const nativeSrc = Object.getOwnPropertyDescriptor(window.HTMLMediaElement.prototype, 'src').get;
	Object.defineProperty(window.HTMLMediaElement.prototype, 'currentSrc', {
		configurable: true,
		get() { return nativeSrc.call(this) || attr.call(this.firstElementChild ?? this, 'src') || ''; }
	});
	Object.assign(window, {
		Request, Response, Headers, TextEncoder, TextDecoder, ReadableStream,
		MessagePort: class {}, BroadcastChannel: class {}, MathMLElement: class {},
		fetch: () => assert.fail('unexpected network request')
	});
	Object.assign(window.URL, { createObjectURL: () => 'blob:https://proxy.test/fixture', revokeObjectURL() {} });
	beforeHook?.(window);
	script.runInContext(dom.getInternalVMContext());
	const api = Object.keys(window).filter(key => key.startsWith('$')).map(key => window[key]).find(v => v?.rewriteJsInner);
	api.setWasm(wasm);
	const context = {
		prefix, config: api.defaultConfig, cookieJar: new api.CookieJar(),
		interface: { codecEncode: encode, codecDecode: value => value && decodeProxiedTargetUrl(prefix.href + value) }
	};
	// Static builds rename the client export along with the runtime file.
	const Client = Object.values(api).find(v => v?.prototype?.hook && v.prototype.rewriteUrl);
	const client = new Client(window, { context, transport: null });
	client.hook();
	return { dom, window, document: window.document, client, nativeAttr: (element, name) => attr.call(element, name), nativeData: node => data.call(node) };
}

test('inline Svelte anchors survive rewriting and Unicode script text round-trips without HTML decoding', t => {
	const { document } = loadPage(t, 'https://arena.test/');
	const code = 'const anchor = "<!---->"; const arrow = "▼ &#x25bc; &amp; >";';
	const host = document.createElement('div');
	host.innerHTML = `<script>${code}</script>`;
	const script = host.firstChild;
	assert.equal(script.firstChild.data, code, 'the running script still contains the comment literal');
	assert.equal(script.textContent, code);
	assert.equal(host.innerHTML, `<script>${code}</script>`);
	script.innerHTML = 'location.href; // 雪';
	assert.equal(script.innerHTML, 'location.href; // 雪');
	assert.notEqual(script.firstChild.data, script.innerHTML, 'executable script still passes through JS rewriting');
	const json = JSON.stringify({ value: '<a href="/test">▼ &#x25bc; &amp; ></a>' });
	script.type = 'application/json';
	script.innerHTML = json;
	assert.equal(script.textContent, json);
	assert.equal(script.firstChild.data, json);
	host.innerHTML = '<svg><text>&#x25bc; &amp; &gt;</text></svg>';
	assert.equal(host.innerHTML, '<svg><text>▼ &amp; &gt;</text></svg>');
	host.innerHTML = null;
	assert.equal(host.childNodes.length, 0);
	host.textContent = null;
	assert.equal(host.textContent, '');
});

test('CSSOM insertRule resolves relative URLs against the linked stylesheet', t => {
	// JSDOM shares the CSSStyleSheet prototype across windows. Capture the
	// actual rule passed to a fresh native slot, not another window's hooks.
	const { window, client } = loadPage(t, 'https://app.test/screen/', win => {
		win.CSSStyleSheet = class { insertRule(rule) { this.rule = rule; } };
	});
	const sheet = new window.CSSStyleSheet();
	sheet.href = client.rewriteUrl('https://cdn.test/css/app.css');
	sheet.insertRule('.tile { background-image: url("./icon.png") }', 0);
	const url = sheet.rule.match(/https?:[^"')]+/)[0];
	assert.equal(decodeProxiedTargetUrl(url), 'https://cdn.test/css/icon.png');
});

test('Google Apps style text updates route a split sprite URL once without changing text readback', t => {
	const { document, nativeData } = loadPage(t, 'https://ogs.google.com/widget/app');
	const style = document.createElement('style');
	const image = document.createTextNode('');
	style.append(".icon {background: url('", image);
	const sprite = 'https://ssl.gstatic.com/gb/images/sprites/icons.png';
	image.data = sprite;
	style.append("')}");
	const actual = nativeData(image);
	assert.equal(decodeProxiedTargetUrl(actual), sprite);
	assert.equal(image.nextSibling.data, "')}");
	assert.equal(image.data, sprite);
	image.data = actual;
	assert.equal(nativeData(image), actual);
	const text = document.createTextNode('');
	text.data = `url('${sprite}')`;
	assert.equal(nativeData(text), `url('${sprite}')`);
});

test('DuckDuckGo-style results keep virtual top navigation in the current tab when window.name changes', t => {
	const { window, document, nativeAttr } = loadPage(t, 'https://duckduckgo.com/?q=test');
	const host = document.createElement('div');
	host.innerHTML = '<a href="https://example.test/" target="_top" rel="noopener noreferrer">Result</a>';
	window.name = 'search';
	const link = host.firstChild;
	assert.equal(nativeAttr(link, 'target'), '_self');
	assert.equal(link.target, '_top');
	link.target = '_PARENT';
	assert.equal(nativeAttr(link, 'target'), '_self');
	for (const target of ['_blank', 'named', '_self']) {
		link.target = target;
		assert.equal(nativeAttr(link, 'target'), target);
	}
});

test('Firefox DOM formAction uses the submitter attribute and resolves against the destination', t => {
	const { document, nativeAttr } = loadPage(t, 'https://form.test/app/');
	for (const tag of ['button', 'input']) {
		const control = document.createElement(tag);
		control.formAction = 'echo?x=1';
		assert.equal(control.getAttribute('formaction'), 'echo?x=1');
		assert.equal(control.formAction, 'https://form.test/app/echo?x=1');
		assert.equal(decodeProxiedTargetUrl(nativeAttr(control, 'formaction')), control.formAction);
	}
});

test('bound timers keep native handler validation and forward arguments', t => {
	// JSDOM does not implement browser timer Web IDL argument checks.
	const { window } = loadPage(t, 'https://openrouter.ai/', win => {
		win.setTimeout = win.setInterval = function (...args) {
			if (!args.length || typeof args[0] === 'symbol') throw new TypeError('timer handler');
			return args;
		};
	});
	for (const timer of [window.setTimeout, window.setInterval.bind(window)]) {
		assert.throws(() => timer(), /timer handler/);
		assert.throws(() => timer(Symbol('invalid')), /timer handler/);
		const fn = () => {};
		assert.deepEqual(timer(fn, 2, 'argument'), [fn, 2, 'argument']);
		assert.notEqual(timer('location.href', 0)[0], 'location.href');
	}
});

test('frame string messages use a sender-realm transfer list and respect the addressed origin', t => {
	const sender = loadPage(t, 'https://child.test/');
	const receiver = loadPage(t, 'https://parent.test/');
	const calls = [];
	receiver.window.postMessage = (...args) => calls.push(args);
	const wrap = sender.window[sender.client.context.config.globals.wrappostmessagefn];
	const proxy = wrap(receiver.window);
	proxy.postMessage('wrong', 'https://elsewhere.test');
	proxy.postMessage('same origin only');
	proxy.postMessage('ready', { targetOrigin: 'https://parent.test' });
	assert.equal(calls.length, 1);
	assert.equal(calls[0][0], 'ready');
	assert.ok(calls[0][2] instanceof sender.window.Array);
});

test('late script type and preload rel produce the same module key as setting them first', t => {
	const { document, nativeAttr } = loadPage(t, 'https://app.test/');
	for (const [tag, url, key, value] of [['script', 'src', 'type', 'module'], ['link', 'href', 'rel', 'modulepreload']]) {
		const early = document.createElement(tag);
		early[key] = value;
		early[url] = '/index.js';
		const expected = nativeAttr(early, url);
		assert.equal(new URL(expected).searchParams.get('$module'), 'module');
		for (const viaAttribute of [false, true]) {
			const late = document.createElement(tag);
			late[url] = '/index.js';
			if (viaAttribute) late.setAttribute(key, value);
			else late[key] = value;
			assert.equal(nativeAttr(late, url), expected);
		}
	}
});

test('static CDN imports, dynamic imports and preloads share module keys including fragments', async () => {
	const { api, context, meta } = loadRuntime();
	context.interface.codecDecode = decodeURIComponent;
	context.cookieJar = new api.CookieJar();
	const moduleUrl = url => new URL(api.rewriteUrl(url, context, meta, { isModule: true }));
	const base = new URL('https://cdn.test/v1/index.js');
	const input = `import './shared.js'; export * from './entry.js?rev=a%2Fb#unit';`;
	const Handler = Object.values(api).find(value => value?.prototype?.handleFetch);
	const HeaderBag = Object.values(api).find(value => value?.fromRawHeaders && value.prototype.clone);
	const handler = new Handler({ context, transport: { ready: true, async request() {
		return { status: 200, statusText: 'OK', headers: [['content-type','text/javascript']], body: new TextEncoder().encode(input).buffer };
	} } });
	const rawClientUrl = new URL(api.rewriteUrl(meta.base.href, context, meta));
	const response = await handler.handleFetch({ rawUrl: moduleUrl(base.href), rawClientUrl, rawReferrer: rawClientUrl.href,
		initialHeaders: HeaderBag.fromRawHeaders([]), rawDestination: 'script', method: 'GET', mode: 'cors', clientId: 'page' });
	const external = typeof response.body === 'string' ? response.body : new TextDecoder().decode(response.body);
	const inline = api.rewriteJsInner(input, base.href, context, { ...meta, base }, true).js;
	for (const js of [external, inline]) {
		const actual = [...js.matchAll(/'([^']*\/frame\/[^']+)'/g)].map(m => new URL(m[1], context.prefix).href);
		assert.deepEqual(actual, ['shared.js', 'entry.js?rev=a%2Fb#unit'].map(path => moduleUrl(new URL(path, base).href).href));
	}
});

test('Blob worker routing carries the worker kind and module flag without leaking either into the worker URL', () => {
	const { api, context, meta } = loadRuntime();
	const blob = 'blob:https://example.test/fixture';
	for (const destination of ['worker', 'sharedworker']) for (const isModule of [false, true]) {
		const url = new URL(api.rewriteUrl(blob, context, meta, { destination, isModule }));
		assert.ok(url.href.startsWith(context.prefix.href));
		assert.equal(url.searchParams.get('$dest'), destination);
		assert.equal(url.searchParams.get('$module'), isModule ? 'module' : null);
		assert.equal(api.unrewriteUrl(url.href, context), blob);
	}
	assert.equal(api.rewriteUrl(blob, context, meta), context.prefix.href + blob);
});

test('about:srcdoc inherits the Duck.ai rewrite origin only within its own controller frame', t => {
	const owner = loadPage(t, 'https://duck.ai/chat');
	const child = loadPage(t, 'https://duck.ai/');
	// Start on HTTP so JSDOM provides storage before the DOM hooks run.
	child.dom.reconfigure({ url: 'about:srcdoc' });
	child.window.parent = owner.window;
	assert.equal(child.client.url.href, 'about:srcdoc');
	assert.equal(child.client.meta.origin.origin, 'https://duck.ai');
	owner.client.context.prefix = new URL('https://proxy.test/other/');
	assert.equal(child.client.meta.origin.origin, 'null');
});

test('Discord can find its own script and stylesheet by original URL through the Base32 codec', t => {
	const { document, nativeAttr } = loadPage(t, 'https://discord.com/');
	const script = document.createElement('script');
	script.src = '/assets/oneTrust/otSDKStub.js';
	const link = document.createElement('link');
	link.href = 'https://cdn.example.test/shared.css';
	document.head.append(script, link);
	assert.ok(!nativeAttr(script, 'src').includes('otSDKStub.js'));
	assert.equal(document.querySelector("script[src*='otSDKStub.js']"), script);
	assert.equal(document.querySelectorAll('link[href="https://cdn.example.test/shared.css"]').item(0), link);
	assert.equal(document.querySelector('script[src*="other.js"]'), null);
});

test('TikTok can reuse selected and blob-backed media sources without double proxying', t => {
	const { window, document, nativeAttr } = loadPage(t, 'https://www.tiktok.com/explore');
	const video = document.createElement('video');
	const source = document.createElement('source');
	const cdn = 'https://v16-webapp-prime.us.tiktok.com/video/tos/clip/?a=%2B&a=2';
	assert.equal(video.currentSrc, '');
	source.src = cdn;
	video.append(source);
	assert.equal(video.currentSrc, cdn);
	video.src = video.currentSrc;
	assert.equal(decodeProxiedTargetUrl(nativeAttr(video, 'src')), cdn);
	video.src = '';
	assert.equal(nativeAttr(video, 'src'), '', 'recycling a player must not fetch the feed as video');
	const objectUrl = window.URL.createObjectURL(new window.Blob());
	video.src = source.src = objectUrl;
	assert.equal(objectUrl, 'blob:https://www.tiktok.com/fixture');
	assert.equal(nativeAttr(video, 'src'), 'blob:https://proxy.test/fixture');
	assert.equal(video.src, objectUrl);
	assert.equal(video.currentSrc, objectUrl);
	assert.equal(source.src, objectUrl);
});

test('Instagram poster and responsive image properties retain original URLs on readback', t => {
	const { document, nativeAttr } = loadPage(t, 'https://www.instagram.com/reels/');
	const video = document.createElement('video');
	video.poster = '/cover.jpg?x=a%2Fb';
	assert.equal(video.poster, 'https://www.instagram.com/cover.jpg?x=a%2Fb');
	const candidates = `${video.poster} 320w, https://scontent.cdninstagram.com/p.jpg?q=1,2 640w`;
	for (const tag of ['img', 'source']) {
		const element = document.createElement(tag);
		element.srcset = candidates;
		assert.equal(element.srcset, candidates);
		const actual = nativeAttr(element, 'srcset').split(', ').map(part => decodeProxiedTargetUrl(part.split(' ')[0]));
		assert.deepEqual(actual, [video.poster, 'https://scontent.cdninstagram.com/p.jpg?q=1,2']);
		element.removeAttribute('srcset');
		assert.equal(element.srcset, '');
	}
});

test('a failed worker import does not leave the next application chunk unrewritten', () => {
	const { api, context, rewrite } = loadRuntime();
	const base = new URL('blob:https://discord.com/fixture');
	const invalid = 'import "./relative.js";';
	for (const input of [invalid, new TextEncoder().encode(invalid)]) {
		assert.throws(() => api.rewriteJsInner(input, base.href, context, { base, origin: base }, true), /Invalid URL/i);
		assert.equal(rewrite('location.href;').js, `${context.config.globals.wrapfn}(location).href;`);
	}
});

test('rewritten CSS matcher parses on Node 22 and still matches case-insensitive URL functions', () => {
	const { api, context, meta } = loadRuntime();
	const css = 'body { background-image: UrL("../assets/game.webp"); }';
	const rewritten = api.rewriteCss(css, context, meta);

	assert.ok(
		rewritten.includes(`${context.prefix.href}${encodeURIComponent('https://example.test/assets/game.webp')}`),
		'CSS url() references are still routed through the proxy'
	);
});

test('srcset rewriting preserves comma-containing Poki CDN URLs and candidate descriptors', () => {
	const { api, context } = loadRuntime();
	const base = new URL('https://poki.com/en/g/drive-mad');
	const srcset = 'https://img.poki-cdn.com/game.png?f=auto,quality=80 1x, https://img.poki-cdn.com/game@2x.png?f=auto,quality=80 2x';
	const rewritten = api.rewriteSrcset(srcset, context, { base, origin: base });

	assert.equal(rewritten.split(', ').length, 2, 'each density candidate remains separate');
	assert.equal(
		rewritten,
		'https://proxy.test/frame/https%3A%2F%2Fimg.poki-cdn.com%2Fgame.png%3Ff%3Dauto%2Cquality%3D80?%24io=https%3A%2F%2Fpoki.com 1x, https://proxy.test/frame/https%3A%2F%2Fimg.poki-cdn.com%2Fgame%402x.png%3Ff%3Dauto%2Cquality%3D80?%24io=https%3A%2F%2Fpoki.com 2x'
	);
});

test('rewrites reuse 64 MiB but replace the instance one page above it', () => {
	const { state, context, rewrite } = loadRuntime();
	const input = 'location.href;';
	const bytes = new TextEncoder().encode(input);
	const first = rewrite(input);
	assert.equal(first.js, `${context.config.globals.wrapfn}(location).href;`);
	const original = state.memory;
	growTo(original, 64 * MiB);
	rewrite(bytes);
	assert.equal(state.memory, original);
	original.grow(1);
	const result = rewrite(bytes);
	assert.notEqual(state.memory, original);
	assert.ok(state.memory.buffer.byteLength < 2 * MiB);
	assert.notEqual(result.js.buffer, original.buffer);
	assert.notEqual(result.map.buffer, original.buffer);
	assert.equal(new TextDecoder().decode(result.js), first.js);
	assert.deepEqual(result.map, first.map);
	assert.equal(rewrite(input).js, first.js);
	assert.equal(state.instances, 2);
	assert.equal(state.compilations, 1);
});

test('a nested rewrite waits for the outer call before retiring a 192 MiB heap', () => {
	const { state, context, rewrite } = loadRuntime();
	let inner;
	context.interface.codecEncode = url => {
		growTo(state.memory, 192 * MiB);
		inner = rewrite('location.href;');
		assert.equal(state.instances, 1);
		return encodeURIComponent(url);
	};
	const outer = rewrite('import "./chunk.js"; location.href;', true);
	assert.ok(outer.js.includes(encodeURIComponent('https://example.test/chunk.js')));
	assert.ok(outer.js.endsWith(inner.js));
	assert.equal(state.instances, 2);
	assert.ok(state.memory.buffer.byteLength < 2 * MiB);
	assert.equal(rewrite('location.href;').js, inner.js);
	assert.equal(state.compilations, 1);
});

test('a throwing site rule still releases the checked-out rewriter', () => {
	const { state, context, rewrite } = loadRuntime();
	const first = rewrite('location.href;');
	growTo(state.memory, 65 * MiB);
	context.config.siteFlags = { '[': {} };
	assert.throws(() => rewrite('location.href;'), { name: 'SyntaxError' });
	assert.equal(state.instances, 2);
	context.config.siteFlags = {};
	assert.equal(rewrite('location.href;').js, first.js);
});
