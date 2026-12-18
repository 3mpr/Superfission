import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';
import { convertHtmlToSvg } from './svg.ts';
import { hardenStaticBuild, LLMS_FILE, tellSurvey, verifyOutput } from './stealth.ts';
import { isHtmlShell, PAYLOAD_FILE, readRouteDocument, unpackShellText } from './pack.ts';
import { NEBULA_SCRUB_WORDS } from './scrub.ts';

// node --import tsx --test build/stealth.test.mjs

const SEED = 'stealth-test-seed';
const CUSTOM_ELEMENT = /^[a-z][a-z0-9._]*-[a-z0-9._-]+$/;
// The service worker's own shape check for hashed assets (public/sw.js).
const STATIC_ASSET = /^_astro\/[^/]+\.[\w-]{8,}\.(?:css|m?js)$/;

const PAGE = `<!DOCTYPE html><html lang="en"><head><script>self.__ddxBase=new URL("./",location.href).href</script><meta charset="UTF-8"><meta name="generator" content="Astro v9"><meta name="astro-view-transitions-enabled" content="true"><meta name="theme-color" content="#14171f"><title>Superfission</title><link href="./nebula.css" rel="stylesheet" id="stylesheet"><link href="./_astro/app.abcd9876.css" rel="stylesheet"><script type="module" src="./_astro/proxyUserAgent.abcd1234.js"></script></head><body class="min-h-full"><nebula-browser><div data-tabs=""><button type="button" data-action="home" title="Cloak tab">Home</button><a href="./en_US/games/index.html">Games</a></div><sf-ad-unit aria-label="Advertisement"><iframe data-aa="2465870" src="//acceptable.a-ads.com/2465870/?size=Adaptive"></iframe></sf-ad-unit></nebula-browser><img src="./cloaks/google.png" alt=""></body></html>`;
const CHUNK = `const proxyUserAgent = "proxyUserAgent";\nexport function saveProxyUserAgent(value) { return { key: proxyUserAgent, value, mode: "cloak tab" }; }\nexport const relayLabel = "Relay server";\n`;
const WORKER = `importScripts('./dnr-sw.js');\nconst cacheName = \`nebula-static:\${self.location.pathname}:v1\`;\nself.addEventListener("message", (event) => { if (event.data === "superfission:sw-ping") event.source.postMessage("pong"); });\n`;

async function fixture() {
	const root = await mkdtemp(join(tmpdir(), 'nebula-stealth-'));
	const write = async (path, content) => {
		await mkdir(join(root, path, '..'), { recursive: true });
		await writeFile(join(root, path), content);
	};
	await write('index.html', PAGE);
	await write('en_US/index.html', PAGE.replaceAll('./', '../').replaceAll('../nebula.css', '../nebula.css'));
	await write('en_US/index.svg', convertHtmlToSvg(PAGE));
	await write('en_US/index.xhtml', '<?xml version="1.0" encoding="UTF-8"?>\n' + convertHtmlToSvg(PAGE));
	await write('en_US/index.svgz', gzipSync(Buffer.from(convertHtmlToSvg(PAGE), 'utf8')));
	await write('en_US/games/index.html', PAGE);
	await write('loading/index.html', '<!DOCTYPE html><html><head><title>Loading page...</title><link href="../nebula.css" rel="stylesheet"></head><body><div class="loading">Loading</div></body></html>');
	await write('_astro/proxyUserAgent.abcd1234.js', CHUNK);
	await write('_astro/app.abcd9876.css', '/* Superfission workspace */\nnebula-browser{display:block;color:red}\n.proxyuseragentfeedback{color:blue}\n');
	await write('_astro/orphanChunk.deadbeef.js', 'export const unused = "proxy";\n');
	await write('nebula.css', "/* Base theme */\n/* Superfission's palette */\nhtml{background:#14171f}\n");
	await write('cloaks/google.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
	await write('cloaks/classroom.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 4, 5, 6]));
	await write('dnr-sw.js', 'self.SF_DNR = { compile() { return "declarativeNetRequest"; } };\n');
	await write('sw.js', WORKER);
	await write('manifest.webmanifest', JSON.stringify({ name: 'Superfission', description: 'A sleek, tabbed web workspace.' }));
	return {
		root,
		read: (path) => readFile(join(root, path), 'utf8'),
		close: () => rm(root, { recursive: true, force: true })
	};
}

const walk = async (dir, out = [], base = '') => {
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const rel = base ? `${base}/${entry.name}` : entry.name;
		if (entry.isDirectory()) await walk(join(dir, entry.name), out, rel);
		else out.push(rel);
	}
	return out.sort();
};

test('hardenStaticBuild removes every purpose word from the served surface', async () => {
	const fx = await fixture();
	try {
		const report = await hardenStaticBuild(fx.root, { seed: SEED });
		const files = await walk(fx.root);
		const texts = new Map(await Promise.all(files.filter((f) => /\.(?:js|css|html|svg|xhtml|webmanifest)$/.test(f)).map(async (f) => [f, await fx.read(f)])));

		// 1. Asset names.
		assert.ok(!files.includes('nebula.css') && !files.includes('dnr-sw.js') && !files.some((f) => f.startsWith('cloaks/')), 'purpose-revealing file names are gone');
		const css = files.filter((f) => /^[a-z0-9]{6}\.css$/.test(f));
		assert.equal(css.length, 1, 'the base stylesheet has an opaque name');
		assert.match(await fx.read(css[0]), /\/\* Base theme \*\//, 'neutral comments are kept');
		assert.doesNotMatch(await fx.read(css[0]), /Superfission/, 'comments naming the product are dropped');
		const cloakDir = files.filter((f) => /^[a-z0-9]{6}\/[a-z0-9]{6}\.png$/.test(f));
		assert.equal(cloakDir.length, 2, 'cloak images live under an opaque folder');
		assert.deepEqual(await readFile(join(fx.root, cloakDir[0])), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), 'binary assets are moved, never rewritten');
		assert.match(report.renamed['nebula.css'], /^[a-z0-9]{6}\.css$/);
		assert.match(report.renamed['dnr-sw.js'], /^[a-z0-9]{6}\.js$/);

		// 2. Chunks keep the service worker's `<name>.<hash>.<ext>` contract.
		const chunks = files.filter((f) => f.startsWith('_astro/') && f.endsWith('.js'));
		assert.equal(chunks.length, 1, 'the unreferenced chunk is pruned');
		assert.match(chunks[0], STATIC_ASSET);
		assert.equal(report.chunks, 3, 'every hashed asset is renamed');
		assert.equal(report.pruned, 1);

		// 3. DOM names that CSS must spell are renamed to valid custom element names.
		const element = Object.entries(report.renamed).find(([from]) => from === 'nebula-browser')?.[1];
		assert.ok(element && CUSTOM_ELEMENT.test(element), `renamed element ${element} is a valid custom element name`);
		const appCss = await fx.read(files.find((f) => /^_astro\/[a-z0-9]{6}\.abcd9876\.css$/.test(f)));
		assert.match(appCss, new RegExp(`^\\s*${element}\\{display:block`), 'the stylesheet uses the same name as the markup');
		assert.doesNotMatch(appCss, /Superfission|nebula|proxyuseragentfeedback/);

		// 4. HTML routes are static blog pages with the application beside them
		//    in an encrypted payload; what the browser restores still works.
		const routeDocs = files.filter((f) => /(?:^|\/)index\.(?:html|svg|svgz|xhtml)$/.test(f) && f !== 'loading/index.html');
		assert.equal(routeDocs.length, 6);
		assert.equal(report.packed, 6);
		const htmlRoutes = routeDocs.filter((f) => f.endsWith('index.html'));
		assert.equal(htmlRoutes.length, 3);
		for (const file of routeDocs) {
			const shipped = file.endsWith('.svgz') ? '' : await fx.read(file);
			if (shipped && file.endsWith('.html')) {
				assert.ok(isHtmlShell(shipped), `${file} is a static page with the bootstrap attached`);
				assert.ok(files.includes(file.replace(/index\.html$/, PAYLOAD_FILE)), `${file} has its payload beside it`);
			} else if (shipped) {
				assert.match(shipped, /id="p-[0-9a-f]{8}">/, `${file} is a shell`);
			}
			const restored = readRouteDocument(join(fx.root, file), SEED);
			assert.match(restored, new RegExp(`<${element}[\\s>]`), `${file} restores the workspace element`);
			assert.match(restored, /data-action="home"/);
			assert.match(restored, new RegExp(chunks[0].replaceAll('.', '\\.')), `${file} references the renamed chunk`);
			assert.doesNotMatch(restored, /nebula-browser|nebula\.css|cloaks\//);
		}
		// A crawler that reads the page without running scripts sees a blog.
		const shell = await fx.read('index.html');
		for (const plain of ['nebula', 'data-action', 'nebula.css', '_astro/proxyUserAgent', 'sf-ad-frame', '<body class', 'Superfission', '__ddxBase']) {
			assert.ok(!shell.includes(plain), `the page does not expose ${plain}`);
		}
		assert.match(shell, /<title>[^<]*Margin of Error[^<]*<\/title>/);
		assert.match(shell, /<meta name="description" content="[^"]{60,}">/);
		assert.match(shell, /<h1>Margin of Error<\/h1>/, 'the site root is the blog index');
		const visible = shell.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
		assert.ok(visible.length > 1200, `the page carries real article text (${visible.length} characters)`);
		const adFrames = shell.match(/<iframe\b[^>]*><\/iframe>/g) ?? [];
		assert.equal(adFrames.length, 2, 'the page carries the ad unit beside and inside the article');
		for (const frame of adFrames) {
			assert.match(frame, /data-aa="2465870"/, 'the same ad zone as the application');
			assert.match(frame, /src="\/\/acceptable\.a-ads\.com\/2465870\/\?size=Adaptive"/);
			assert.match(frame, / loading="lazy"><\/iframe>$/, 'complete and lazy, so it is never loaded behind the application');
		}
		assert.match(shell, /<link rel="modulepreload" href="[^"]*\.js">/, "the application's scripts are preloaded for browsers");
		assert.doesNotMatch(shell, /astro-view-transitions|generator|localhost/, 'no router, framework or build-machine hints');
		assert.equal(JSON.parse(await fx.read(files.find((f) => f === PAYLOAD_FILE))).d.length > 100, true, 'the payload is an opaque JSON document');
		// The same study blog, summarised for language-model crawlers.
		assert.match(await fx.read(LLMS_FILE), /^# Margin of Error\n\n> Short, careful explanations/);
		assert.doesNotMatch(await fx.read(LLMS_FILE), /nebula|superfission|proxy|cloak|games/i, 'llms.txt names nothing about the application');
		const loading = await fx.read('loading/index.html');
		assert.match(loading, /class="loading"/, 'the script-free loading page is left alone');
		assert.ok(!isHtmlShell(loading) && !loading.includes('id="p-'), 'and never packed');
		assert.match(loading, new RegExp(report.renamed['nebula.css']), 'but still points at the renamed stylesheet');

		// 5. JavaScript keeps its behaviour with opaque strings.
		const chunk = await fx.read(chunks[0]);
		assert.doesNotMatch(chunk, /"proxyUserAgent"|cloak tab|Relay server/, 'strings are not readable');
		assert.match(chunk, /const proxyUserAgent = /, 'an identifier that doubles as a stored key keeps its name');
		const context = { atob, TextDecoder, Uint8Array };
		vm.createContext(context);
		const save = /export function (\w+)\(value\)/.exec(chunk);
		assert.ok(save && save[1] !== 'saveProxyUserAgent', 'purely internal identifiers are renamed too');
		const relay = /\nexport const (\w+) = /.exec(chunk)[1];
		vm.runInContext(chunk.replace(/^export /gm, '').replace(/\nexport /g, '\n') + `\nresult = [${save[1]}("x"), ${relay}];`, context);
		assert.equal(vm.runInContext('result[0].key', context), 'proxyUserAgent', 'a storage key keeps its exact value');
		assert.equal(vm.runInContext('result[0].mode', context), 'cloak tab');
		assert.equal(vm.runInContext('result[1]', context), 'Relay server');
		const worker = await fx.read('sw.js');
		assert.doesNotMatch(worker, /nebula-static|superfission:sw-ping|dnr-sw/, 'the worker hides its cache name and message types');
		assert.match(worker, new RegExp(`importScripts\\('\\./${report.renamed['dnr-sw.js']}'\\)`), 'and still finds its renamed companion');
		assert.match(await fx.read(report.renamed['dnr-sw.js']), /self\.SF_DNR = \{ compile\(\) \{ return _\$d[a-z0-9]{4}\("/, 'workers get their own decoder');

		// 6. Verification is clean and idempotent.
		assert.deepEqual(verifyOutput(texts), []);
		const again = await hardenStaticBuild(fx.root, { seed: SEED });
		assert.equal(again.packed, 0, 'shells are never packed twice');
		assert.equal(again.chunks, 0);
		assert.deepEqual(await walk(fx.root), files);
	} finally {
		await fx.close();
	}
});

test('hardenStaticBuild fails the build when a scrub word survives', async () => {
	const fx = await fixture();
	try {
		await writeFile(join(fx.root, 'leftover.css'), 'a{font-family:"scramjet"}\n');
		await assert.rejects(hardenStaticBuild(fx.root, { seed: SEED }), /scrub word\(s\) survived:[\s\S]*leftover\.css: scramjet/);
	} finally {
		await fx.close();
	}
});

test('hardening can be limited to names and strings without packing', async () => {
	const fx = await fixture();
	try {
		const report = await hardenStaticBuild(fx.root, { seed: SEED, pack: false, prune: false });
		assert.equal(report.packed, 0);
		assert.equal(report.pruned, 0);
		assert.ok(!existsSync(join(fx.root, '_astro/orphanChunk.deadbeef.js')), 'the orphan is still renamed');
		assert.ok(existsSync(join(fx.root, '_astro', report.renamed._unused ?? '')) || (await walk(fx.root)).some((f) => /^_astro\/[a-z0-9]{6}\.deadbeef\.js$/.test(f)), 'pruning is off: the orphan stays on disk');
		const page = await fx.read('index.html');
		assert.ok(page.startsWith('<!DOCTYPE html>'), 'the page is still a plain document');
		assert.doesNotMatch(page, /nebula-browser|nebula\.css|proxyUserAgent\.abcd1234/, 'with opaque names');
		assert.equal(unpackShellText(page, SEED), page, 'nothing to unpack');
	} finally {
		await fx.close();
	}
});

const STATIC_DIST = process.env.STATIC_DIST;
test('the published static build is hardened end to end', { skip: !STATIC_DIST }, async () => {
	const root = STATIC_DIST;
	const files = await walk(root);
	const forbidden = /nebula-browser|nebula-embedded|nebula\.css|cloaks\/|proxyUserAgent\.|proxyContext|adblock-bypass/i;
	for (const file of files) {
		assert.ok(!forbidden.test(file), `path ${file} reveals nothing`);
		if (!/\.(?:css|webmanifest|txt)$/.test(file)) continue;
		assert.doesNotMatch(await readFile(join(root, file), 'utf8'), /nebula|cloak|proxy|scramjet|wisp/i, `${file} has no purpose words`);
	}
	const htmlRoutes = files.filter((file) => file.endsWith('index.html') && file !== 'loading/index.html');
	assert.ok(htmlRoutes.length >= 27, `every HTML route is packed (${htmlRoutes.length})`);
	for (const file of files) {
		if (!file.endsWith('index.html') || file === 'loading/index.html') continue;
		const shipped = await readFile(join(root, file), 'utf8');
		assert.ok(isHtmlShell(shipped), `${file} ships as a static page`);
		assert.match(shipped, /<title>[^<]*Margin of Error[^<]*<\/title>/, `${file} reads as the blog`);
		// ...and tells every categorisation service what kind of site it is.
		assert.match(shipped, /<meta name="classification" content="Education">/, `${file} carries classification metadata`);
		assert.match(shipped, /<meta name="rating" content="General">/, `${file} carries a content rating`);
		assert.match(shipped, /<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org"/, `${file} carries structured data`);
		assert.match(shipped, /<nav aria-label="Sections">[\s\S]*?<a href="[^"]*">Computer science<\/a>/, `${file} presents computing as one of its subjects`);
		assert.doesNotMatch(shipped, /nebula|superfission|proxy|cloak|scramjet|wisp|unblock|games|relay|localhost/i, `${file} names nothing about the application`);
		assert.ok(files.includes(file.replace(/index\.html$/, PAYLOAD_FILE)), `${file} has its encrypted payload`);
		const restored = readRouteDocument(join(root, file));
		assert.match(restored, /id="?stylesheet"?|data-action="?home"?/, `${file} restores the app`);
	}
	for (const file of ['en_US/index.svg', 'en_US/index.svgz', 'jp/settings/pr/index.xhtml']) {
		const shipped = file.endsWith('.svgz') ? '' : await readFile(join(root, file), 'utf8');
		if (shipped) {
			assert.match(shipped, /id="p-[0-9a-f]{8}">/, `${file} ships as a shell`);
			assert.doesNotMatch(shipped, /games|settings|catalog|extensions|localhost/, `${file} does not list the site's pages`);
			assert.match(shipped, /^<svg[^>]*><title>Margin of Error — Notes on mathematics and computer science<\/title>/, `${file} names the study blog and nothing else`);
		}
		const restored = readRouteDocument(join(root, file));
		assert.match(restored, /id="?stylesheet"?|data-action="?home"?/, `${file} restores the app`);
	}
	// Crawler-facing side files agree with the pages.
	const robots = await readFile(join(root, 'robots.txt'), 'utf8');
	assert.match(robots, /^User-Agent: \*\nAllow: \/\n/, 'crawlers are invited to read the static pages');
	assert.equal((robots.match(/^Disallow: .*$/gm) ?? []).join(''), `Disallow: /*${PAYLOAD_FILE}`, 'only the application payload is kept from them');
	const llms = await readFile(join(root, LLMS_FILE), 'utf8');
	assert.match(llms, /^# Margin of Error\n\n> Short, careful explanations/, 'llms.txt summarises the study blog');
	assert.match(llms, /## Sections\n- Algebra\n- Geometry\n- Calculus\n- Probability\n- Number theory\n- Computer science\n/);
	assert.doesNotMatch(llms, /nebula|superfission|proxy|cloak|scramjet|wisp|unblock|games|relay|localhost/i, 'llms.txt names nothing about the application');
	assert.match(await readFile(join(root, 'manifest.webmanifest'), 'utf8'), /"categories": \[[^\]]*"education"/, 'the manifest lists the site under education');
	const scripts = files.filter((file) => file.endsWith('.js'));
	assert.ok(scripts.length > 20);
	for (const file of scripts) {
		const source = await readFile(join(root, file), 'utf8');
		for (const word of NEBULA_SCRUB_WORDS) assert.ok(!source.toLowerCase().includes(word), `${file} has no "${word}"`);
		assert.doesNotMatch(source, /superfission-embed|"nebula-settings"|"cloak"|sf:\/\/games|Proxy service worker/, `${file} hides its strings`);
	}
	// Strong purpose words are gone from every script; only generic API words
	// such as the JavaScript `Proxy` builtin or `incognito` remain.
	const sources = await Promise.all(scripts.map((file) => readFile(join(root, file), 'utf8')));
	for (const source of sources) assert.doesNotMatch(source, /nebula|superfission|cloak|relay|unblock|bypass|about:blank/i);
	const survey = tellSurvey(new Map(scripts.map((file, index) => [file, sources[index]])));
	const remaining = Object.values(survey).reduce((sum, n) => sum + n, 0);
	assert.ok(remaining < 900, `remaining matches are generic words only (${remaining})`);
});
