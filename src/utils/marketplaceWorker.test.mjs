import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const workerSource = await readFile(
	new URL('../../public/sw.js', import.meta.url),
	'utf8'
);
const dnrSource = await readFile(
	new URL('../../public/dnr-sw.js', import.meta.url),
	'utf8'
);

test('static worker imports its bundled scripts relative to the package directory', () => {
	assert.deepEqual(createWorker().imports, [
		'./scram-controller/controller.sw.js',
		'./dnr-sw.js',
		'./marketplace-config.js'
	]);
});

function createWorker(
	origin = 'https://nebulaproxy.io',
	answer = async () => ({
		status: 200,
		headers: [['content-type', 'text/css']],
		body: new TextEncoder().encode('body{}').buffer
	})
) {
	const handlers = {};
	const paths = [];
	const imports = [];
	class Channel {
		port1 = { onmessage: null, close() {} };
		port2 = {};
	}
	const client = {
		postMessage(message, ports) {
			paths.push(message.path);
			Promise.resolve(answer(message)).then(
				data => channel.port1.onmessage({ data }),
				e => channel.port1.onmessage({ data: { error: String(e) } })
			);
		}
	};
	let channel;
	class MessageChannel extends Channel {
		constructor() {
			super();
			channel = this;
		}
	}
	const self = {
		location: { origin: 'http://localhost:8080' },
		clients: { get: async () => client, claim: async () => {} },
		skipWaiting: async () => {},
		addEventListener(type, handler) {
			handlers[type] = handler;
		}
	};
	vm.runInNewContext(workerSource, {
		self,
		importScripts: (...scripts) => {
			imports.push(...scripts);
			self.__catalogOrigin = origin;
		},
		$scramjetController: { shouldRoute: () => false },
		Headers,
		MessageChannel,
		Request,
		Response,
		URL,
		setTimeout,
		clearTimeout
	});
	async function request(path, init = {}) {
		let response;
		const event = {
			request: new Request(`http://localhost:8080${path}`, init),
			clientId: 'tab1',
			respondWith(promise) {
				response = Promise.resolve(promise);
			}
		};
		handlers.fetch(event);
		return response;
	}
	return { request, paths, handlers, imports };
}

test('static worker routes package CSS via requesting client and preserves MIME/body', async () => {
	const worker = createWorker();
	const res = await worker.request(
		'/packages/com.nebula.gruvbox/theme.css?x=1'
	);
	assert.equal(res.status, 200);
	assert.equal(res.headers.get('content-type'), 'text/css');
	assert.equal(await res.text(), 'body{}');
	assert.deepEqual(worker.paths, [
		'/packages/com.nebula.gruvbox/theme.css?x=1'
	]);
});

test('worker preserves remote errors and does not intercept non-marketplace paths', async () => {
	const worker = createWorker('https://nebulaproxy.io', async () => ({
		status: 404,
		headers: [['content-type', 'application/json']],
		body: new TextEncoder().encode('{"error":"missing"}').buffer
	}));
	const res = await worker.request('/api/packages/com.nebula.oled');
	assert.equal(res.status, 404);
	assert.equal(await res.text(), '{"error":"missing"}');
	assert.equal(await worker.request('/en_US/'), undefined);
	assert.equal(worker.paths.length, 1);
});

test('server worker leaves marketplace requests to the server', async () => {
	assert.equal(
		await createWorker('').request('/api/packages/com.nebula.oled'),
		undefined
	);
});

test('package HTML is rehosted with HTML MIME without intercepting proxy or ranged traffic', async () => {
	const handlers = {};
	const scope = 'https://cdn.jsdelivr.net/gh/TwiLabs/nebula@candidate/';
	const fetched = [];
	const self = {
		location: new URL(scope + 'sw.js'),
		registration: { scope },
		addEventListener(type, handler) {
			handlers[type] = handler;
		}
	};
	vm.runInNewContext(workerSource, {
		self,
		importScripts() {},
		Headers,
		Request,
		Response,
		URL,
		$scramjetController: { shouldRoute: () => false },
		fetch: async request => {
			fetched.push(request.url);
			return new Response('<html><body>Loading</body></html>', {
				headers: { 'content-type': 'text/plain' }
			});
		}
	});
	async function request(url, init = {}) {
		let result;
		handlers.fetch({
			request: new Request(url, init),
			respondWith(promise) {
				result = Promise.resolve(promise);
			}
		});
		return result;
	}
	const response = await request(scope + 'loading/index.html');
	assert.ok(response, 'worker handles package loading HTML');
	assert.equal(
		response.headers.get('content-type'),
		'text/html; charset=utf-8'
	);
	assert.match(await response.text(), /<body>Loading<\/body>/);
	assert.equal(
		await request(scope + 'study/science/frame/index.html'),
		undefined
	);
	assert.equal(
		await request(scope + 'loading/index.html', {
			headers: { range: 'bytes=0-3' }
		}),
		undefined
	);
	assert.equal(
		await request('https://cdn.jsdelivr.net/loading/index.html'),
		undefined
	);
	assert.equal(fetched.length, 1);
});

function createProxyWorker(route) {
	const handlers = {};
	const bridged = [];
	const timers = [];
	const client = {
		postMessage(message, ports) {
			bridged.push(message);
			const port = ports?.[0];
			if (port) {
				queueMicrotask(() => {
					try { port.postMessage({ decision: { cancel: true } }); } catch {}
				});
			}
		}
	};
	const self = {
		location: { origin: 'https://nebula.example' },
		clients: {
			get: async () => client,
			claim: async () => {},
			matchAll: async () => [client]
		},
		skipWaiting: async () => {},
		addEventListener(type, handler) {
			handlers[type] = handler;
		}
	};
	const context = {
		self,
		$scramjetController: { shouldRoute: () => true, route },
		Headers,
		MessageChannel,
		Request,
		Response,
		URL,
		setTimeout(callback, ms) {
			const timer = { callback, ms };
			timers.push(timer);
			return timer;
		},
		clearTimeout(timer) {
			if (timer) timer.cleared = true;
		}
	};
	context.importScripts = (...scripts) => {
		for (const script of scripts) {
			if (script.includes('dnr-sw')) vm.runInContext(dnrSource, context);
		}
	};
	vm.createContext(context);
	vm.runInContext(workerSource, context);

	const prefix = 'https://nebula.example/study/science/ctrl1/frame1/';
	function fetchProxied(real, { destination, legacy, initiator, ...init } = {}) {
		const url = legacy
			? prefix + encodeURIComponent(real)
			: context.SF_DNR.proxiedUrlFor(prefix, real);
		const request = new Request(initiator ? `${url}?%24io=${encodeURIComponent(initiator)}` : url, init);
		if (destination) Object.defineProperty(request, 'destination', { value: destination });
		let result;
		handlers.fetch({
			request,
			clientId: 'tab1',
			respondWith(promise) {
				result = Promise.resolve(promise);
			},
			waitUntil() {}
		});
		return result;
	}
	return { handlers, bridged, timers, fetchProxied };
}

test('static worker evaluates synced DNR rules and bridged webRequest decisions for proxied subresources', async () => {
	const { handlers, bridged, fetchProxied } = createProxyWorker(() =>
		new Response('proxied-body', { headers: { 'x-a': '1', 'content-type': 'text/plain' } })
	);

	// No rules synced yet: requests pass through to the proxy route.
	assert.equal((await fetchProxied('https://ads.example/banner.js')).status, 200);

	handlers.message({
		data: {
			type: 'superfission:dnr-sync',
			snapshot: {
				version: 1,
				rules: [
					{
						extId: 'ext1',
						kind: 'dynamic',
						rule: {
							id: 1,
							action: { type: 'block' },
							condition: { urlFilter: '*ads.example*' }
						}
					},
					{
						extId: 'ext1',
						kind: 'dynamic',
						rule: {
							id: 2,
							action: {
								type: 'modifyHeaders',
								responseHeaders: [
									{ header: 'x-test', operation: 'set', value: 'yes' }
								]
							},
							condition: { urlFilter: '*example.com/ok*' }
						}
					}
				]
			}
		}
	});

	const blocked = await fetchProxied('https://ads.example/banner.js', { legacy: true });
	assert.equal(blocked.status, 403, 'DNR block rule applies in the worker');

	// Production URLs use Nebula's Base32 codec (Loader.astro), not
	// encodeURIComponent: the same block must fire for a Base32 segment.
	{
		let base32Result;
		handlers.fetch({
			request: new Request(
				'https://nebula.example/study/science/ctrl1/frame1/NB2HI4DTHIXS6YLEOMXGK6DBNVYGYZJPMJQW43TFOIXGU4Y'
			),
			clientId: 'tab1',
			respondWith(promise) {
				base32Result = Promise.resolve(promise);
			},
			waitUntil() {}
		});
		assert.equal((await base32Result).status, 403, 'DNR block applies to Base32-codec proxied URLs');
	}

	const modified = await fetchProxied('https://example.com/ok');
	assert.equal(modified.status, 200);
	assert.equal(modified.headers.get('x-test'), 'yes', 'DNR response header op applies');
	assert.equal(await modified.text(), 'proxied-body');

	// Live webRequest: the SW bridges to the client and honors cancel.
	handlers.message({
		data: {
			type: 'superfission:webrequest-sync',
			armedEvents: ['onBeforeRequest'],
			prefilterHosts: ['*']
		}
	});
	const bridgedBlock = await fetchProxied('https://www.example.com/anything.js');
	assert.equal(bridgedBlock.status, 403, 'webRequest cancel from the client blocks');
	assert.ok(
		bridged.some(m => m.type === 'superfission:webrequest-query' && m.event === 'onBeforeRequest'),
		'worker bridged an onBeforeRequest query to the client'
	);
});

test('only Speedtest’s denied OneTrust region lookup takes the XHR network error path', async () => {
	const region = 'https://geolocation.onetrust.com/cookieconsentpub/v1/geo/location';
	const initiator = 'https://www.speedtest.net';
	let cancelled = false;
	const { fetchProxied } = createProxyWorker(() => new Response(new ReadableStream({
		cancel() { cancelled = true; }
	}), { status: 403, headers: { 'content-type': 'text/html; charset=utf-8' } }));
	assert.equal((await fetchProxied(region, { initiator })).type, 'error');
	assert.ok(cancelled);
	for (const [url, init] of [
		[region, { initiator: 'https://speedtest.net.example' }],
		[region, { initiator, destination: 'iframe' }],
		[region, { initiator, method: 'POST' }],
		['https://www.speedtest.net/api/js/servers', { initiator }],
		[`${region}/other`, { initiator }]
	]) assert.equal((await fetchProxied(url, init)).status, 403);
	const json = createProxyWorker(() => Response.json({ country: 'DE' }));
	assert.deepEqual(await (await json.fetchProxied(region, { initiator })).json(), { country: 'DE' });
});

test('Duck chat streams have time to start; suggestions and EventSource keep their normal timeout', async () => {
	const { fetchProxied, timers } = createProxyWorker(() => new Response('ok'));
	const chat = 'https://duck.ai/duckchat/v1/chat';
	const headers = { accept: 'text/event-stream' };
	for (const [url, init, budget] of [
		[chat, { method: 'POST', headers }, 300000],
		[chat, { headers }, 25000],
		['https://duckduckgo.com/duckchat/v1/status', {}, 300000],
		['https://duckduckgo.com/ac/?q=wifi&type=list', {}, 25000],
		['https://duck.ai.example/duckchat/v1/status', {}, 25000]
	]) {
		await fetchProxied(url, init);
		assert.equal(timers.pop()?.ms, budget, url);
	}
});

test('proxied Discord HTML drops only integrity-bound style preloads, keeping the response stream', async () => {
	const style = `</assets/main.css>; rel=preload; as=style; integrity='sha384-original'`;
	const keep = [
		'<https://example.org/a,b>; rel=preconnect; title="one, two"',
		'</assets/app.js>; rel=preload; as=script; integrity="sha384-script"',
		'</theme.css>; rel=preload; as=style',
		'</other.css>; rel=stylesheet; as=style; integrity="sha384-other"'
	];
	const body = '<link rel="stylesheet" href="/assets/main.css" integrity="sha384-actual">';
	const page = (link, type = 'text/html; charset=utf-8') => new Response(body, {
		headers: { link, 'content-type': type, 'content-security-policy': "default-src 'self'" }
	});
	let upstream = page([keep[0], style, ...keep.slice(1)].join(', '));
	const { handlers, fetchProxied } = createProxyWorker(() => upstream);
	handlers.message({ data: { type: 'superfission:shields-sync', enabled: false } });
	const result = await fetchProxied('https://discord.com/', { destination: 'document' });
	assert.equal(result.headers.get('link'), keep.join(', '));
	assert.equal(result.headers.get('content-security-policy'), "default-src 'self'");
	assert.equal(result.body, upstream.body);
	assert.equal(await result.text(), body);

	upstream = page('</main.css>; integrity="sha384-hash"; AS="style"; rel="preload"');
	assert.equal(await fetchProxied('https://discord.com.example/'), upstream);
	assert.equal((await fetchProxied('https://discord.com/')).headers.has('link'), false);
	upstream = page(style, 'text/css');
	assert.equal(await fetchProxied('https://discord.com/assets/main.css'), upstream);
});

test('destinationless media GETs match DNR media rules and stream without a route timer', async () => {
	const { handlers, fetchProxied, timers } = createProxyWorker(({ request }) => {
		const partial = request.headers.get('range') === 'bytes=2-3';
		const headers = new Headers({ 'content-type': 'video/mp4' });
		if (partial) headers.set('content-range', 'bytes 2-3/4');
		return new Response(partial ? 'cd' : 'abcd', { status: partial ? 206 : 200, headers });
	});
	const rule = {
		id: 1,
		condition: { resourceTypes: ['media'] },
		action: {
			type: 'modifyHeaders',
			responseHeaders: [{ header: 'x-media', operation: 'set', value: 'yes' }]
		}
	};
	handlers.message({
		data: {
			type: 'superfission:dnr-sync',
			snapshot: { version: 1, rules: [{ extId: 'media', kind: 'dynamic', rule }] }
		}
	});
	const video = 'https://v16-webapp-prime.us.tiktok.com/video/tos/useast5/clip/?a=1988';
	const feedCdn = 'https://v16m-webapp.tiktokcdn-us.com/0123456789abcdef0123456789abcdef/65aabcde';
	for (const url of [
		video,
		`${feedCdn}/video/tos/useast5/clip/`,
		'https://scontent.cdninstagram.com/o1/v/t2/clip.mp4?bytestart=0&byteend=4095',
		'https://video.xx.fbcdn.net/v/t42/movie.mp4',
		'https://cdn.discordapp.com/attachments/1/2/clip.webm?ex=123',
		'https://media.discordapp.net/attachments/1/2/clip.mp4',
		'https://rr1.googlevideo.com/videoplayback',
		'https://video.twimg.com/segment.ts'
	]) {
		const res = await fetchProxied(url);
		assert.equal(res.status, 200, url);
		assert.equal(res.headers.get('x-media'), 'yes', url);
		assert.equal(timers.length, 0, url);
	}
	const range = { headers: { range: 'bytes=2-3' } };
	const partial = await fetchProxied(video, range);
	assert.equal(partial.status, 206);
	assert.equal(partial.headers.get('x-media'), 'yes');
	assert.equal(partial.headers.get('content-range'), 'bytes 2-3/4');
	assert.equal(partial.headers.get('content-type'), 'video/mp4');
	assert.equal(await partial.text(), 'cd');
	const file = await fetchProxied('https://example.org/data.bin', range);
	assert.equal(file.status, 206);
	assert.equal(file.headers.has('x-media'), false);
	assert.equal(timers.length, 0);

	for (const [url, init, budget = 25000] of [
		['https://www.tiktok.com/api/feed/?type=video'],
		['https://v16.tiktok.com.example/video/tos/clip/'],
		['https://v16-webapp-prime.us.tiktok.com/video/tos/thumbnail.jpg'],
		[`${feedCdn}/video/tos/useast5/thumbnail.webp`],
		['https://v16m-webapp.tiktokcdn-us.com/api/video/tos/clip/'],
		['https://www.instagram.com/api/v1/clips/?bytestart=0&byteend=1'],
		['https://www.instagram.com/api/v1/clip.mp4'],
		['https://scontent.cdninstagram.com/photo.jpg?bytestart=1&byteend=2'],
		['https://notfbcdn.net/v/clip.mp4'],
		['https://cdn.discordapp.com/attachments/1/2/photo.png'],
		['https://cdn.discordapp.com/attachments/1/2/script.js'],
		['https://static.cdninstagram.com/rsrc.php/app.js', { destination: 'script' }, 60000],
		[video, { destination: 'image' }],
		[video, { method: 'HEAD' }],
		[video, { method: 'POST' }, 300000]
	]) {
		const res = await fetchProxied(url, init);
		assert.equal(res.headers.has('x-media'), false, url);
		assert.equal(timers.pop()?.ms, budget, url);
	}
});

test('heavy social scripts get a bounded 60s through the controller rewrite', async () => {
	const discord = 'https://discord.com/assets/app.abcd.js?build=2';
	const { fetchProxied, timers } = createProxyWorker(() => new Response('rewritten'));
	for (const [url, destination, budget] of [
		[discord, 'script', 60000],
		[discord, '', 60000],
		['https://lf16-tiktok-web.ttwstatic.com/obj/tiktok-web/app.js', 'script', 60000],
		['https://static.cdninstagram.com/rsrc.php/v4/app.js', 'script', 60000],
		['https://static.xx.fbcdn.net/rsrc.php/v4/app.js', '', 60000],
		['https://discord.com/assets/index.css', 'style', 25000],
		['https://discord.com/api/test.js', 'script', 25000],
		['https://discord.com.example/assets/app.js', 'script', 25000]
	]) {
		const response = await fetchProxied(url, { destination });
		assert.equal(await response.text(), 'rewritten');
		const timer = timers.pop();
		assert.equal(timer.ms, budget, url);
		assert.ok(timer.cleared, url);
	}
	const slow = createProxyWorker(() => new Promise(() => {}));
	const pending = slow.fetchProxied(discord, { destination: 'script' });
	assert.equal(slow.timers[0].ms, 60000);
	slow.timers[0].callback();
	assert.equal((await pending).status, 504);
});

test('Scramjet controller keeps its encoded navigation prefix beneath the package root', async () => {
	const loader = await readFile(
		new URL('../components/settings/Loader.astro', import.meta.url),
		'utf8'
	);
	const { staticAssetLocation } = await import('./staticAssetLocation.ts');
	const expression = loader.match(/^\s*prefix:\s*(.+),\s*$/m)?.[1];
	assert.ok(expression, 'controller config supplies a prefix');
	const resolvePrefix = new Function(
		'staticAssetLocation',
		'location',
		`return (${expression});`
	);
	const page =
		'https://cdn.jsdelivr.net/gh/TwiLabs/n4x8p1kd@0b8b6fb/en_US/games/index.svg';
	assert.equal(
		resolvePrefix(staticAssetLocation, { href: page }),
		'/gh/TwiLabs/n4x8p1kd@0b8b6fb/study/science/'
	);
	assert.equal(
		resolvePrefix(staticAssetLocation, {
			href: 'https://nebula.example/en_US/'
		}),
		'/study/science/'
	);
});

test('static worker answers 502 (not a rejected fetch) when the transport route fails', async () => {
	const handlers = {};
	const self = {
		location: { origin: 'https://nebula.example' },
		clients: {
			get: async () => null,
			claim: async () => {},
			matchAll: async () => []
		},
		skipWaiting: async () => {},
		addEventListener(type, handler) {
			handlers[type] = handler;
		}
	};
	const context = {
		self,
		$scramjetController: {
			shouldRoute: () => true,
			route: async () => {
				throw new Error('Request failed with error code 35: SSL connect error');
			}
		},
		Headers,
		MessageChannel,
		Request,
		Response,
		URL,
		console: { error() {}, log() {}, warn() {} },
		setTimeout,
		clearTimeout
	};
	context.importScripts = () => {};
	vm.createContext(context);
	vm.runInContext(workerSource, context);

	let result;
	handlers.fetch({
		request: new Request(
			`https://nebula.example/study/science/ctrl1/frame1/${encodeURIComponent('https://chromewebstore.google.com/')}`
		),
		clientId: 'tab1',
		respondWith(promise) {
			result = Promise.resolve(promise);
		},
		waitUntil() {}
	});
	const response = await result;
	assert.equal(response.status, 502);
	assert.match(await response.text(), /could not fetch that resource/);
});
