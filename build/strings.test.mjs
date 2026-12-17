import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import {
	applyIdentifierRenames,
	encodeTellStrings,
	planIdentifierRenames
} from './strings.ts';
import { derivePackConfig, unXorBase64 } from './pack.ts';

// node --import tsx --test build/strings.test.mjs

const TELLS = /proxy|cloak|relay|transport|unblock|bypass|games/i;
const KEY = derivePackConfig('strings-test').key;

const RUNTIME_PART = `"use strict";
const out = {};
out.literal = "proxy server";
out.double = 'Cloak tab';
out.key = { "proxyUserAgent": 1, plain: "relay host", ["unblocked"]: 2 };
out.computed = out.key["proxyUserAgent"];
out.tpl = \`cloak \${out.literal} games\`;
out.tail = \`x \${out.literal} unblocker\`;
out.only = \`bypass\`;
out.regex = /proxy|cloak/i.test("PROXY");
out.case = (() => { switch ("a") { case"bypass": return 1; default: return 2; } })();
out.directive = "use strict";
out.unicode = "中文 proxy ✓";
out.deep = { transport: { relay: "relay" } };
out.blob = "${'A'.repeat(2400)}proxy${'B'.repeat(2400)}";
`;
const SAMPLE = `import { helper } from "./proxyThing.abcd1234.js";
import("./unblockable.js").then((m) => m);
${RUNTIME_PART}export default out;
`;

function evaluate(code) {
	const context = { atob, TextDecoder, Uint8Array, result: undefined };
	vm.createContext(context);
	vm.runInContext(`${code}\nresult = out;`, context);
	return context.result;
}

test('tell strings become decoder calls with identical runtime values', () => {
	const { code, encoded, skipped } = encodeTellStrings(RUNTIME_PART, 'chunk.js', TELLS, KEY);
	assert.ok(encoded >= 15, `encoded ${encoded} literals`);
	assert.equal(skipped.length, 1, 'only the data blob is skipped');
	for (const plain of ['"proxy server"', "'Cloak tab'", '"relay host"', 'unblocker', '/proxy|cloak/i', 'case"bypass"', '"中文 proxy ✓"']) {
		assert.ok(!code.includes(plain), `${plain} is no longer readable`);
	}
	// The directive prologue stays first; the decoder follows it.
	assert.match(code, /^"use strict";\nfunction _\$d[a-z0-9]{4}\(s\)\{var b=atob\(s\)/);
	const out = evaluate(code);
	assert.equal(out.literal, 'proxy server');
	assert.equal(out.double, 'Cloak tab');
	assert.deepEqual({ ...out.key }, { proxyUserAgent: 1, plain: 'relay host', unblocked: 2 });
	assert.equal(out.computed, 1, 'computed access resolves to the same property');
	assert.equal(out.tpl, 'cloak proxy server games');
	assert.equal(out.tail, 'x proxy server unblocker');
	assert.equal(out.only, 'bypass');
	assert.equal(out.regex, true, 'regular expressions keep their pattern and flags');
	assert.equal(out.case, 2, 'minified `case"x"` keeps its tokens apart');
	assert.equal(out.directive, 'use strict');
	assert.equal(out.unicode, '中文 proxy ✓');
	assert.equal(out.deep.transport.relay, 'relay', 'string values that equal identifier names are untouched');
	// Large data blobs that spell a tell only by chance are left alone.
	assert.ok(code.includes(out.blob), 'the blob stays verbatim');
	assert.equal(out.blob.length, 4805);
});

test('module specifiers are never rewritten', () => {
	const { code } = encodeTellStrings(SAMPLE, 'module.js', TELLS, KEY);
	assert.match(code, /from\s?"\.\/proxyThing\.abcd1234\.js"/, 'static import specifier is load-bearing');
	assert.match(code, /import\("\.\/unblockable\.js"\)/, 'dynamic import specifier stays static for the bundler');
	const body = code.replace(/^import[^\n]*\n/gm, '').replace(/export default out;\s*$/, '');
	assert.equal(evaluate(body).tpl, 'cloak proxy server games');
});

test('files without tells and unparsable input are returned untouched', () => {
	const plain = 'const a = "hello";\nexport default a;\n';
	assert.deepEqual(encodeTellStrings(plain, 'plain.js', TELLS, KEY), { code: plain, encoded: 0, skipped: [] });
	const broken = 'const = "proxy";';
	const result = encodeTellStrings(broken, 'broken.js', TELLS, KEY);
	assert.equal(result.code, broken);
	assert.equal(result.encoded, 0);
	assert.equal(result.skipped.length, 1);
});

test('every decoder payload decrypts to the original literal', () => {
	const { code } = encodeTellStrings(RUNTIME_PART, 'chunk.js', TELLS, KEY);
	const payloads = [...code.matchAll(/_\$\w{5}\("([A-Za-z0-9+/=]+)"\)/g)];
	assert.ok(payloads.length >= 15);
	for (const [, payload] of payloads) assert.ok(TELLS.test(unXorBase64(payload, KEY)), 'only tell strings are encoded');
});

test('identifier renames are planned only for names that are never reached through text', () => {
	const files = [
		{ name: 'a.js', code: 'const proxyUserAgent = 1;export{proxyUserAgent};function clearProxyLoadTimeout(){}function armProxyLoadTimeout(){}const o={cloakTab:1};let cloak=2;tab.cloak;chrome.proxy;o.onProxyError;o.proxyApi;x.Proxy;class A{locationProxy(){}}' },
		{ name: 'b.js', code: 'import{proxyUserAgent as p}from"./a.js";const s="proxyUserAgent";const q="clearProxyLoadTimeout"+p;const r="arm"+"ProxyLoadTimeout";' }
	];
	const planned = planIdentifierRenames(files, TELLS, ['proxyApi', 'onProxyError']);
	assert.ok(!planned.includes('proxyUserAgent'), 'a name that is also a string may be a storage key or dynamic access');
	assert.ok(!planned.includes('clearProxyLoadTimeout'), 'a name inside another string is reached through text');
	assert.ok(planned.includes('armProxyLoadTimeout'), 'the concatenation in b.js does not contain the whole name');
	assert.ok(planned.includes('cloakTab'));
	assert.ok(!planned.includes('cloak'), 'bare words are only taken from the audited list');
	assert.ok(!planned.includes('proxyApi') && !planned.includes('onProxyError'), 'chrome.* shim names stay');
	assert.deepEqual(planIdentifierRenames(files, TELLS, ['proxyApi', 'onProxyError'], ['cloak']).filter((n) => n === 'cloak'), ['cloak']);
});

test('identifier renames apply consistently and keep every file parsing', () => {
	const files = [
		{ name: 'a.js', code: 'export function armProxyLoadTimeout(x){return x+1}\nexport const cloakTab = 2;\n' },
		{ name: 'b.js', code: 'import { armProxyLoadTimeout as f, cloakTab as t } from "./a.js";\nexport const result = f(t);\n' }
	];
	const planned = planIdentifierRenames(files, TELLS, []);
	assert.deepEqual(planned, ['armProxyLoadTimeout', 'cloakTab']);
	const renames = new Map([['armProxyLoadTimeout', 'zq1'], ['cloakTab', 'zq2']]);
	const renamed = applyIdentifierRenames(files, renames);
	assert.equal(renamed[0].code, 'export function zq1(x){return x+1}\nexport const zq2 = 2;\n');
	assert.equal(renamed[1].code, 'import { zq1 as f, zq2 as t } from "./a.js";\nexport const result = f(t);\n');
	const context = {};
	vm.createContext(context);
	// Link the two modules by hand: the renamed export and import must agree.
	vm.runInContext(renamed[0].code.replace(/export /g, ''), context);
	vm.runInContext('const f = zq1, t = zq2;\n' + renamed[1].code.replace(/^import[^\n]*\n/m, '').replace(/export /g, ''), context);
	assert.equal(vm.runInContext('result', context), 3);
	assert.deepEqual(applyIdentifierRenames(files, new Map()), files, 'an empty plan is a no-op');
});
