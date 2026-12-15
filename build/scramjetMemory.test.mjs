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
		self, URL, URLSearchParams, Headers, Response, TextEncoder, TextDecoder,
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
function loadPage(t, page) {
	const prefix = new URL('https://proxy.test/frame/');
	const encode = url => encodeProxiedTargetUrl('', url);
	const dom = new JSDOM('', { url: prefix.href + encode(page), runScripts: 'outside-only' });
	const { window } = dom;
	t.after(() => window.close());
	const attr = window.Element.prototype.getAttribute;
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
	return { dom, window, document: window.document, client, nativeAttr: (element, name) => attr.call(element, name) };
}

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
