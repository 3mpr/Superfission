import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { scramjetPath } from '@mercuryworkshop/scramjet/path';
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
		performance, crypto, EventTarget, Event, atob, WebSocket: class {},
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

// Grow real linear memory to exact page boundaries without a huge JS fixture.
function growTo(memory, bytes) {
	memory.grow((bytes - memory.buffer.byteLength) / 65536);
}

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
