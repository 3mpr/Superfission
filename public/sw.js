importScripts('./scram-controller/controller.sw.js');
importScripts('./dnr-sw.js');
importScripts('./marketplace-config.js');

// The upstream controller logs "service worker activated, notifying
// clients to revive" on every activation (visible after hard reloads).
// Filter just that line; everything else passes through untouched.
if (typeof console !== 'undefined' && typeof console.log === 'function') {
	const sfNativeConsoleLog = console.log.bind(console);
	console.log = (...args) => {
		try {
			if (
				typeof args[0] === 'string' &&
				args[0].startsWith('service worker activated')
			) {
				return;
			}
		} catch {}
		sfNativeConsoleLog(...args);
	};
}

const workerScope = self.registration?.scope
	? new URL(self.registration.scope)
	: null;
// Cache only build-fingerprinted assets, never mutable runtime scripts or HTML.
const staticCachePrefix = workerScope
	? `nebula-static:${workerScope.href}:`
	: '';
const staticCacheName = `${staticCachePrefix}v1`;
const staticCacheLimit = 128;

async function clearOldStaticCaches() {
	if (!workerScope || typeof caches === 'undefined') return;
	try {
		const names = await caches.keys();
		await Promise.all(
			names
				.filter(
					name =>
						name.startsWith(staticCachePrefix) &&
						name !== staticCacheName
				)
				.map(name => caches.delete(name))
		);
	} catch {
		// Storage access must not prevent the proxy worker from activating.
	}
}

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event =>
	event.waitUntil(
		Promise.all([
			self.clients.claim(),
			clearOldStaticCaches(),
			broadcastDnrHello()
		])
	)
);

function isStaticAsset(request, url) {
	if (
		request.method !== 'GET' ||
		request.mode === 'navigate' ||
		['no-store', 'reload', 'no-cache'].includes(request.cache) ||
		!workerScope ||
		typeof caches === 'undefined' ||
		url.origin !== workerScope.origin ||
		url.search ||
		!url.pathname.startsWith(workerScope.pathname) ||
		!/^_astro\/(?:[^/]+\/)*[^/]+\.[\w-]{8,}\.(?:css|m?js|woff2?|ttf|otf|png|jpe?g|gif|webp|avif|svg|ico)$/.test(
			url.pathname.slice(workerScope.pathname.length)
		) ||
		[
			'range',
			'authorization',
			'cache-control',
			'pragma',
			'if-none-match',
			'if-modified-since',
			'if-match',
			'if-unmodified-since'
		].some(name => request.headers.has(name))
	)
		return false;
	return true;
}

function canCacheStaticResponse(response) {
	return (
		response.status === 200 &&
		!response.redirected &&
		!/(?:^|,)\s*(?:no-store|no-cache|private)\b/i.test(
			response.headers.get('cache-control') || ''
		) &&
		!response.headers.get('vary')
			?.split(',').some(name => name.trim() === '*') &&
		!/^(?:text\/html|application\/xhtml\+xml)\b/i.test(
			response.headers.get('content-type') || ''
		)
	);
}

// Some CDNs serve error bodies and occasionally even real assets with a
// generic text/plain type; browsers refuse stylesheets under strict MIME
// checking. Correct only clearly-wrong types on known asset extensions.
function withCorrectedMime(response, url) {
	if (!response || response.status !== 200 || response.type === 'opaque' || response.redirected)
		return response;
	const pathname = url.pathname.toLowerCase();
	let type = null;
	if (pathname.endsWith('.css')) type = 'text/css; charset=utf-8';
	else if (/\.(?:m?js)$/.test(pathname)) type = 'text/javascript; charset=utf-8';
	if (!type) return response;
	const current = (response.headers.get('content-type') || '').toLowerCase();
	if (
		current.includes(type.split(';')[0]) ||
		(type.startsWith('text/javascript') && current.includes('javascript'))
	)
		return response;
	// Only rescue missing/generic types. HTML/XHTML fallbacks and other real
	// types must pass through untouched (they also stay uncacheable).
	if (
		current &&
		!current.startsWith('text/plain') &&
		!current.startsWith('application/octet-stream')
	)
		return response;
	const headers = new Headers(response.headers);
	headers.set('content-type', type);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}

function logicalAssetKey(pathname) {
	const base = pathname.split('/').pop() || '';
	const match = base.match(
		/^(.+?)\.[\w-]{8,}\.(css|m?js|woff2?|ttf|otf|png|jpe?g|gif|webp|avif|svg|ico)$/i
	);
	return match ? `${match[1]}.${match[2].toLowerCase()}` : null;
}

const inflightIndexFetches = new Map();

function fetchIndexText(docUrl) {
	let pending = inflightIndexFetches.get(docUrl);
	if (pending) return pending;
	pending = (async () => {
		try {
			const response = await fetch(docUrl, { cache: 'no-cache' });
			if (!response.ok) return '';
			return await response.text();
		} catch {
			return '';
		} finally {
			inflightIndexFetches.delete(docUrl);
		}
	})();
	inflightIndexFetches.set(docUrl, pending);
	return pending;
}

// Entry documents at mutable revisions (@latest) are cached by browsers and
// CDNs far longer than the hashed assets they reference survive: after the
// next publish, a cached index.html/index.xml points at dead hashes and the
// CDN answers text/plain 404s. When a fingerprinted asset 404s under such a
// revision, re-read a fresh entry document and serve the current build of
// the same logical asset instead.
async function remapStaleAsset(request) {
	try {
		const requestUrl = new URL(request.url);
		if (!/@latest(?:\/|$)/.test(requestUrl.pathname)) return null;
		const logical = logicalAssetKey(requestUrl.pathname);
		if (!logical || !workerScope) return null;
		const docUrls = [];
		if (request.referrer) {
			try {
				const referrer = new URL(request.referrer);
				if (referrer.origin === workerScope.origin) docUrls.push(referrer.href);
			} catch {}
		}
		docUrls.push(new URL('index.html', workerScope.href).href);
		for (const docUrl of docUrls) {
			const text = await fetchIndexText(docUrl);
			if (!text) continue;
			for (const match of text.matchAll(
				/_astro\/([A-Za-z0-9._-]+\.(?:css|m?js|woff2?|ttf|otf|png|jpe?g|gif|webp|avif|svg|ico))/gi
			)) {
				if (logicalAssetKey(`/${match[1]}`) !== logical) continue;
				const candidate = new URL(`_astro/${match[1]}`, workerScope.href);
				try {
					const response = await fetch(candidate.href, { cache: 'no-cache' });
					if (response.ok) return withCorrectedMime(response, candidate);
				} catch {}
				return null;
			}
		}
	} catch {}
	return null;
}

function staticAssetResponse(event) {
	const result = (async () => {
		let cache;
		try {
			cache = await caches.open(staticCacheName);
			const cached = await cache.match(event.request);
			if (cached) return { response: cached };
		} catch {
			// Private browsing, eviction or quota errors fall back to the network.
		}
		let response = await fetch(event.request);
		if (response.status === 404) {
			const remapped = await remapStaleAsset(event.request);
			if (remapped) response = remapped;
		}
		return { response: withCorrectedMime(response, new URL(event.request.url)), cache };
	})();
	// Register lifetime work synchronously; cache writes never delay the response.
	event.waitUntil(
		result
			.then(async ({ response, cache }) => {
				if (!cache || !canCacheStaticResponse(response)) return;
				await cache.put(event.request, response.clone());
				const keys = await cache.keys();
				await Promise.all(
					keys
						.slice(0, Math.max(0, keys.length - staticCacheLimit))
						.map(key => cache.delete(key))
				);
			})
			.catch(() => {})
	);
	return result.then(({ response }) => response);
}

function isPackageHtml(request, url = new URL(request.url)) {
	if (
		request.method !== 'GET' ||
		request.headers.has('range') ||
		!workerScope
	)
		return false;
	if (
		url.origin !== workerScope.origin ||
		!url.pathname.startsWith(workerScope.pathname)
	)
		return false;
	const path = url.pathname.slice(workerScope.pathname.length);
	return /^(?:index\.html|(?:loading|en_US|jp)\/(?:[\w-]+\/)*index\.html)$/.test(
		path
	);
}

function isPackageEntryDocument(request, url = new URL(request.url)) {
	if (
		request.method !== 'GET' ||
		request.headers.has('range') ||
		!workerScope
	)
		return false;
	if (
		url.origin !== workerScope.origin ||
		!url.pathname.startsWith(workerScope.pathname)
	)
		return false;
	const path = url.pathname.slice(workerScope.pathname.length);
	return /^(?:index\.(?:xml|svg|xhtml|xsl)|(?:loading|en_US|jp)\/(?:[\w-]+\/)*index\.(?:xml|svg|xhtml|xsl))$/.test(
		path
	);
}

// Navigation requests use redirect mode "manual": the browser rejects a
// fetched Response that followed a redirect ("a redirected response was used
// for a request whose redirect mode is not 'follow'"). Hosts normalize
// documents (for example Pages redirecting ".../index.html" to its
// directory), so present the followed response as a plain one. The document
// keeps the URL that was requested.
function plainDocumentResponse(response) {
	if (!response || !response.redirected) return response;
	try {
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers
		});
	} catch {
		return response;
	}
}

async function packageHtmlResponse(request) {
	// Entry documents must revalidate: at mutable revisions a cached entry
	// document outlives the hashed assets it references by days.
	const response = plainDocumentResponse(
		await fetch(request.url, { cache: 'no-cache' })
	);
	if (
		response.status !== 200 ||
		response.type === 'opaque' ||
		(response.url && !isPackageHtml(new Request(response.url)))
	)
		return response;
	const headers = new Headers(response.headers);
	headers.set('content-type', 'text/html; charset=utf-8');
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}

function marketplaceFailure(message, status) {
	return new Response(message, {
		status,
		headers: {
			'cache-control': 'no-store',
			'content-type': 'text/plain; charset=utf-8'
		}
	});
}

async function marketplaceResponse(event) {
	// Never borrow another page's bridge when the requesting client is gone.
	if (!event.clientId)
		return marketplaceFailure('Marketplace page unavailable', 503);
	let client;
	try {
		client = await self.clients.get(event.clientId);
	} catch {
		return marketplaceFailure('Marketplace page unavailable', 503);
	}
	if (!client || typeof client.postMessage !== 'function')
		return marketplaceFailure('Marketplace page unavailable', 503);

	const path =
		new URL(event.request.url).pathname + new URL(event.request.url).search;
	if (typeof MessageChannel !== 'function')
		return marketplaceFailure('Marketplace transport unavailable', 502);
	let channel;
	try {
		channel = new MessageChannel();
	} catch {
		return marketplaceFailure('Marketplace transport unavailable', 502);
	}

	const response = new Promise(resolve => {
		let settled = false;
		const signal = event.request.signal;
		const timeout = setTimeout(() => {
			finish(marketplaceFailure('Marketplace transport timed out', 504));
		}, 12000);
		const onAbort = () =>
			finish(marketplaceFailure('Marketplace request cancelled', 503));
		const cleanup = () => {
			clearTimeout(timeout);
			signal?.removeEventListener('abort', onAbort);
			channel.port1.onmessage = null;
			channel.port1.onmessageerror = null;
			try {
				channel.port1.close();
			} catch {
				// The port may already be closed after a failed transfer.
			}
			try {
				channel.port2.close();
			} catch {
				// Closing a transferred port is best-effort.
			}
		};
		const finish = result => {
			if (settled) return;
			settled = true;
			cleanup();
			resolve(result);
		};

		channel.port1.onmessage = ({ data }) => {
			try {
				if (
					!data ||
					typeof data !== 'object' ||
					data.error ||
					!Number.isInteger(data.status) ||
					data.status < 200 ||
					data.status > 599
				)
					throw new Error('Invalid marketplace response');
				const headers = new Headers(data.headers);
				for (const name of [
					'content-length',
					'content-encoding',
					'transfer-encoding',
					'connection',
					'set-cookie'
				])
					headers.delete(name);
				// Keep relayed marketplace responses out of HTTP caches.
				headers.set('cache-control', 'no-store');
				finish(
					new Response(
						data.status === 204 ||
							data.status === 205 ||
							data.status === 304 ||
							event.request.method === 'HEAD'
							? null
							: data.body,
						{
							status: data.status,
							headers
						}
					)
				);
			} catch {
				finish(marketplaceFailure('Marketplace transport failed', 502));
			}
		};
		channel.port1.onmessageerror = () =>
			finish(marketplaceFailure('Marketplace transport failed', 502));
		signal?.addEventListener('abort', onAbort, { once: true });
		if (signal?.aborted) {
			onAbort();
			return;
		}

		try {
			client.postMessage(
				{
					type: 'nebula:marketplace-fetch',
					path,
					method: event.request.method
				},
				[channel.port2]
			);
		} catch {
			finish(marketplaceFailure('Marketplace transport failed', 502));
		}
	});
	return response;
}

const reviveWaiters = new Set();

function notifyReviveWaiters() {
	for (const wake of reviveWaiters) {
		try {
			wake();
		} catch {
			// Waiter cleanup errors must not disrupt other pending requests.
		}
	}
}

self.addEventListener('message', event => {
	const data = event.data;
	if (!data || typeof data !== 'object') return;
	if (data.$controller$init) {
		notifyReviveWaiters();
		return;
	}
	if (data.type === 'superfission:dnr-sync') {
		try {
			sfDnrEngine =
				typeof SF_DNR !== 'undefined' && data.snapshot
					? SF_DNR.compile(data.snapshot)
					: null;
		} catch {
			sfDnrEngine = null;
		}
		return;
	}
	if (data.type === 'superfission:shields-sync') {
		try {
			sfShields = {
				enabled: data.enabled !== false,
				sites: Array.isArray(data.sites) ? data.sites.slice(0, 500) : [],
				adRules: Array.isArray(data.adRules) ? data.adRules.slice(0, 2000) : [],
				trackerRules: Array.isArray(data.trackerRules)
					? data.trackerRules.slice(0, 2000)
					: []
			};
		} catch {}
		return;
	}
	if (data.type === 'superfission:webrequest-sync') {
		try {
			sfWebRequestArmed.clear();
			for (const name of Array.isArray(data.armedEvents) ? data.armedEvents : []) {
				sfWebRequestArmed.add(String(name));
			}
			sfWebRequestHosts = Array.isArray(data.prefilterHosts)
				? data.prefilterHosts.map(h => String(h).toLowerCase()).slice(0, 500)
				: [];
		} catch {}
		return;
	}
	if (
		data.type === 'superfission:sw-ping' &&
		event.ports &&
		event.ports[0]
	) {
		let hasPrefix = false;
		try {
			if (
				typeof data.prefix === 'string' &&
				data.prefix.startsWith('/')
			) {
				const probeUrl = new URL(
					data.prefix + 'probe',
					self.location.origin
				).href;
				hasPrefix = Boolean(
					$scramjetController.shouldRoute({
						request: { url: probeUrl }
					})
				);
			}
		} catch {
			hasPrefix = false;
		}
		try {
			event.ports[0].postMessage({ ok: true, hasPrefix });
		} catch {
			// Caller closed its message port before receiving the reply.
		}
	}
});

function isProxiedFramePath(url) {
	if (
		!workerScope ||
		url.origin !== workerScope.origin ||
		!url.pathname.startsWith(workerScope.pathname) ||
		!self.clients ||
		typeof self.clients.matchAll !== 'function'
	)
		return false;
	const rest = url.pathname.slice(workerScope.pathname.length);
	return /^study\/science\/[a-z0-9]+\/[a-z0-9]+\/.+/i.test(rest);
}

const ROUTE_TIMEOUT_MS = 25000;

// --- Extension network interception (DNR + live webRequest) ---
// The page mirrors its enabled declarativeNetRequest snapshot here
// (superfission:dnr-sync) after every rules mutation; subresource
// requests are evaluated in this worker BEFORE scramjet routing, so
// block/redirect/header rules apply to script/xhr/image/sub_frame
// loads that never pass through page JS. Blocking answers 403 (a
// service worker cannot synthesize ERR_BLOCKED_BY_CLIENT) and
// redirects are re-proxied through the original frame prefix so the
// target stays inside the proxy. Live chrome.webRequest listeners
// run in extension workers: matching requests are bridged to the
// owning client over a MessageChannel (4s budget, then fail open).
let sfDnrEngine = null;
const sfWebRequestArmed = new Set();
let sfWebRequestHosts = [];

// --- Built-in Shields (ad/tracker blocking) ---
// The page owns the policy (per-site settings, rule parsing and counters);
// this worker only mirrors a compact rule shape and enforces it on
// subresources before scramjet routing. Matching mirrors the page engine's
// domain-anchor and wildcard-substring semantics (the trailing separator
// hint is ignored here). Blocks are reported back to the page for counters.
let sfShields = { enabled: true, sites: [], adRules: [], trackerRules: [] };

function sfWithinHost(host, parent) {
	return !!parent && (host === parent || host.endsWith('.' + parent));
}

function sfShieldRuleMatches(targetUrl, rule) {
	try {
		if (!rule || typeof rule !== 'object') return false;
		const url = new URL(targetUrl);
		const host = url.hostname.toLowerCase();
		const domain = typeof rule.domain === 'string' ? rule.domain.toLowerCase() : '';
		if (domain) return sfWithinHost(host, domain);
		const pattern = typeof rule.pattern === 'string' ? rule.pattern.toLowerCase() : '';
		if (!pattern) return false;
		const href = url.href.toLowerCase();
		let at = 0;
		for (const part of pattern.split('*')) {
			if (!part) continue;
			const index = href.indexOf(part, at);
			if (index < 0) return false;
			at = index + part.length;
		}
		return true;
	} catch {
		return false;
	}
}

function sfFirstShieldMatch(targetUrl, rules) {
	if (!Array.isArray(rules)) return null;
	let block = null;
	for (const rule of rules) {
		if (!rule || typeof rule.allow !== 'boolean' || (block && !rule.allow)) continue;
		if (!sfShieldRuleMatches(targetUrl, rule)) continue;
		if (rule.allow) return rule;
		block = rule;
	}
	return block;
}

function sfShieldSettingsForHost(host) {
	let best = null;
	for (const site of sfShields.sites) {
		const siteHost = typeof site?.host === 'string' ? site.host.toLowerCase() : '';
		if (!siteHost || !sfWithinHost(host, siteHost)) continue;
		if (!best || siteHost.length > best.host.length) best = { ...site, host: siteHost };
	}
	return best;
}

function sfShieldVerdict(targetUrl, initiator, resourceType) {
	if (!sfShields.enabled) return null;
	if (resourceType === 'main_frame' || resourceType === 'document') return null;
	let targetHost = '';
	let documentHost = '';
	try {
		targetHost = new URL(targetUrl).hostname.toLowerCase();
	} catch {
		return null;
	}
	try {
		documentHost = initiator ? new URL(initiator).hostname.toLowerCase() : '';
	} catch {
		documentHost = '';
	}
	if (documentHost && targetHost === documentHost) return null;
	const site = documentHost ? sfShieldSettingsForHost(documentHost) : null;
	if (site && site.enabled === false) return null;
	const blockAds = !site || site.blockAds !== false;
	const blockTrackers = !site || site.blockTrackers !== false;
	const ad = sfFirstShieldMatch(targetUrl, sfShields.adRules);
	if (ad && ad.allow) return null;
	const tracker = sfFirstShieldMatch(targetUrl, sfShields.trackerRules);
	if (tracker && tracker.allow) return null;
	if (blockAds && ad) return { host: targetHost, reason: 'ad' };
	if (blockTrackers && tracker && !(documentHost && sfWithinHost(targetHost, documentHost))) {
		return { host: targetHost, reason: 'tracker' };
	}
	return null;
}

async function sfReportShieldBlock(block) {
	try {
		const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
		for (const client of clients) {
			try {
				client.postMessage({ type: 'superfission:shields-blocked', details: block });
			} catch {}
		}
	} catch {}
}

function sfHeadersToArray(headers) {
	try {
		return [...headers.entries()]
			.slice(0, 100)
			.map(([name, value]) => ({ name, value }));
	} catch {
		return [];
	}
}

function sfHostPrefilter(url) {
	if (!sfWebRequestHosts.length) return true;
	try {
		const host = new URL(url).hostname.toLowerCase();
		return sfWebRequestHosts.some(
			h => h === '*' || host === h || host.endsWith('.' + h)
		);
	} catch {
		return false;
	}
}

async function broadcastDnrHello() {
	try {
		const clients = await self.clients.matchAll({
			includeUncontrolled: true,
			type: 'window'
		});
		for (const client of clients) {
			try {
				client.postMessage({ type: 'superfission:dnr-hello' });
			} catch {}
		}
	} catch {}
}

async function sfBridgeWebRequest(event, eventName, details) {
	try {
		if (!event.clientId || typeof MessageChannel !== 'function') return null;
		const client = await self.clients.get(event.clientId);
		if (!client) return null;
		return await new Promise(resolve => {
			let settled = false;
			const channel = new MessageChannel();
			const finish = value => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				try {
					channel.port1.onmessage = null;
					channel.port1.close();
				} catch {}
				resolve(value);
			};
			const timer = setTimeout(() => finish(null), 4000);
			channel.port1.onmessage = e => finish(e.data?.decision ?? null);
			channel.port1.onmessageerror = () => finish(null);
			try {
				client.postMessage(
					{ type: 'superfission:webrequest-query', event: eventName, details },
					[channel.port2]
				);
			} catch {
				finish(null);
			}
		});
	} catch {
		return null;
	}
}

function sfNotifyWebRequest(event, eventName, details) {
	try {
		if (!event.clientId) return;
		const pending = self.clients.get(event.clientId);
		if (pending && typeof pending.then === 'function') {
			pending
				.then(client => {
					try {
						client?.postMessage({
							type: 'superfission:webrequest-notify',
							event: eventName,
							details
						});
					} catch {}
				})
				.catch(() => {});
		}
	} catch {}
}

function sfBlockedResponse() {
	return new Response('Blocked by extension network rules.', {
		status: 403,
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'cache-control': 'no-store'
		}
	});
}

function sfRedirectResponse(event, url) {
	// Returns a 307 Response, or null to fall through to the plain route.
	// Only GET/HEAD may be redirected here: a synthetic 307 on a POST
	// would re-issue the request through the proxy with the body lost
	// or replayed incorrectly, and chrome-extension:// targets cannot
	// be served by this worker at all.
	try {
		const method = String(event.request?.method || 'GET').toUpperCase();
		if (method !== 'GET' && method !== 'HEAD') return null;
		if (
			typeof url !== 'string' ||
			!(url.startsWith('https://') || url.startsWith('http://'))
		) {
			return null;
		}
		const prefix = SF_DNR.framePrefixOf(event.request.url);
		if (!prefix) return null;
		return new Response(null, {
			status: 307,
			headers: {
				location: SF_DNR.proxiedUrlFor(prefix, url),
				'cache-control': 'no-store'
			}
		});
	} catch {
		return null;
	}
}

function sfApplyResponseHeaders(response, ops) {
	try {
		if (!response || !ops?.length) return response;
		const pairs = SF_DNR.applyHeaderOps([...response.headers.entries()], ops);
		const headers = new Headers();
		for (const [name, value] of pairs) headers.append(name, value);
		const nullBody = [204, 205, 304].includes(response.status);
		return new Response(nullBody ? null : response.body, {
			status: response.status,
			statusText: response.statusText,
			headers
		});
	} catch {
		return response;
	}
}

function sfHeaderListSetOps(existingPairs, desiredList) {
	const desired = Array.isArray(desiredList) ? desiredList : [];
	const ops = desired
		.filter(h => h && typeof h.name === 'string' && h.name)
		.map(h => ({ header: h.name, operation: 'set', value: String(h.value ?? '') }));
	const keep = new Set(ops.map(o => o.header.toLowerCase()));
	for (const [name] of existingPairs) {
		if (!keep.has(String(name).toLowerCase())) {
			ops.push({ header: String(name), operation: 'remove' });
		}
	}
	return ops;
}

const sfTikTokDomains = ['tiktok.com', 'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokcdn-eu.com'];
const sfInstagramDomains = ['instagram.com', 'cdninstagram.com', 'fbcdn.net'];

function sfWithinDomains(host, domains) {
	return domains.some(domain => sfWithinHost(host, domain));
}

// MSE fetches have no destination, and the first GET may precede any Range
// requests. Keep DNR classification and the route budget in sync.
function sfIsMediaFetch(req, { hostname: host, pathname }) {
	if (sfWithinHost(host, 'googlevideo.com') || sfWithinHost(host, 'video.twimg.com'))
		return true;
	if (req.method !== 'GET' || req.destination || req.mode === 'navigate') return false;
	if (
		/^v\d/.test(host) &&
		// The For You CDN prepends two hex segments to the usual /video/tos/ path.
		/^\/(?:[a-f\d]{32}\/[a-f\d]{8}\/)?video\/tos\/.+/i.test(pathname) &&
		sfWithinDomains(host, sfTikTokDomains)
	) {
		// TikTok's /video/tos/ objects typically have no file extension.
		return !/\.\w+\/?$/.test(pathname) || /\.mp4\/?$/i.test(pathname);
	}
	// Match the MP4 path even when byte ranges are in bytestart/byteend.
	if (/\.mp4$/i.test(pathname) && sfWithinDomains(host, sfInstagramDomains)) {
		return !host.startsWith('api.') && !/^\/(?:api|graphql)\//.test(pathname);
	}
	return (
		(host === 'cdn.discordapp.com' || host === 'media.discordapp.net') &&
		/^\/(?:ephemeral-)?attachments\/.+\.(?:mp4|webm|mov|mp3|m4a|ogg|opus|wav)$/i.test(pathname)
	);
}

async function sfInterceptedRoute(event) {
	const plain = () => routePlain(event);
	try {
		if (typeof SF_DNR === 'undefined') return plain();
		if (!sfDnrEngine && !sfWebRequestArmed.size && !sfShields.enabled) return plain();
		const req = event.request;
		if (!req) return plain();
		const decoded = SF_DNR.decodeProxiedUrl(req.url);
		if (!decoded) return plain();
		const initiator = req.referrer
			? (SF_DNR.decodeProxiedUrl(req.referrer) ?? req.referrer)
			: '';
		let resourceType = SF_DNR.resourceTypeFromDestination(
			req.destination,
			req.mode
		);
		if (resourceType === 'xmlhttprequest') {
			try {
				if (sfIsMediaFetch(req, new URL(decoded))) resourceType = 'media';
			} catch {}
		}
		const baseDetails = {
			url: decoded,
			method: req.method,
			resourceType,
			initiator,
			tabId: -1,
			requestHeaders: sfHeadersToArray(req.headers)
		};
		const shield = sfShieldVerdict(decoded, initiator, resourceType);
		if (shield) {
			if (typeof event.waitUntil === 'function') event.waitUntil(sfReportShieldBlock(shield));
			return sfBlockedResponse();
		}
		const prefiltered = sfHostPrefilter(decoded);
		if (sfWebRequestArmed.has('onBeforeRequest') && prefiltered) {
			const decision = await sfBridgeWebRequest(
				event,
				'onBeforeRequest',
				baseDetails
			);
			if (decision?.cancel) return sfBlockedResponse();
			if (typeof decision?.redirectUrl === 'string' && decision.redirectUrl) {
				const redirect1 = sfRedirectResponse(event, decision.redirectUrl);
				if (redirect1) return redirect1;
			}
		}
		let verdict = null;
		if (sfDnrEngine) {
			verdict = SF_DNR.evaluate(sfDnrEngine, {
				url: decoded,
				method: req.method,
				resourceType,
				initiator,
				tabId: -1
			});
		}
		if (verdict?.action === 'block') return sfBlockedResponse();
		if (verdict?.action === 'redirect' && verdict.redirectUrl) {
			const redirect2 = sfRedirectResponse(event, verdict.redirectUrl);
			if (redirect2) return redirect2;
		}
		let requestOps = Array.isArray(verdict?.requestHeaderOps)
			? [...verdict.requestHeaderOps]
			: [];
		const responseOps = Array.isArray(verdict?.responseHeaderOps)
			? [...verdict.responseHeaderOps]
			: [];
		if (sfWebRequestArmed.has('onBeforeSendHeaders') && prefiltered) {
			const decision = await sfBridgeWebRequest(
				event,
				'onBeforeSendHeaders',
				baseDetails
			);
			if (decision?.cancel) return sfBlockedResponse();
			if (typeof decision?.redirectUrl === 'string' && decision.redirectUrl) {
				const redirect3 = sfRedirectResponse(event, decision.redirectUrl);
				if (redirect3) return redirect3;
			}
			if (Array.isArray(decision?.requestHeaders)) {
				requestOps = sfHeaderListSetOps(
					[...req.headers.entries()],
					decision.requestHeaders
				);
			}
		}
		let routeEvent = event;
		if (requestOps.length && (req.method === 'GET' || req.method === 'HEAD')) {
			try {
				const pairs = SF_DNR.applyHeaderOps(
					[...req.headers.entries()],
					requestOps
				);
				const headers = new Headers();
				for (const [name, value] of pairs) headers.append(name, value);
				const clonedRequest = new Request(req, { headers });
				routeEvent = {
					request: clonedRequest,
					clientId: event.clientId,
					waitUntil:
						typeof event.waitUntil === 'function'
							? event.waitUntil.bind(event)
							: undefined
				};
			} catch {
				routeEvent = event;
			}
		}
		let response = await routePlain(routeEvent);
		if (sfWebRequestArmed.has('onHeadersReceived') && prefiltered) {
			const decision = await sfBridgeWebRequest(event, 'onHeadersReceived', {
				...baseDetails,
				responseHeaders: sfHeadersToArray(response.headers),
				statusCode: response.status
			});
			if (decision?.cancel) return sfBlockedResponse();
			if (typeof decision?.redirectUrl === 'string' && decision.redirectUrl) {
				const redirect4 = sfRedirectResponse(event, decision.redirectUrl);
				if (redirect4) return redirect4;
			}
			if (Array.isArray(decision?.responseHeaders)) {
				response = sfApplyResponseHeaders(
					response,
					sfHeaderListSetOps([...response.headers.entries()], decision.responseHeaders)
				);
			}
		}
		if (responseOps.length) {
			response = sfApplyResponseHeaders(response, responseOps);
		}
		if (sfWebRequestArmed.has('onCompleted')) {
			sfNotifyWebRequest(event, 'onCompleted', {
				...baseDetails,
				statusCode: response.status
			});
		}
		return response;
	} catch {
		return plain();
	}
}

function routeWithTimeout(event) {
	return sfInterceptedRoute(event);
}

// The budget covers the controller RPC, including full-body script rewrites.
// Once the controller returns a Response, streaming isn't timed.
function routeTimeoutMsFor(event) {
	try {
		const req = event?.request;
		if (!req) return ROUTE_TIMEOUT_MS;
		const method = String(req.method || 'GET').toUpperCase();
		const accept = req.headers?.get?.('accept') || '';
		if (method !== 'GET' && method !== 'HEAD') return 300000;
		if (accept.includes('text/event-stream')) return ROUTE_TIMEOUT_MS;
		const destination = String(req.destination || '').toLowerCase();
		if (destination === 'video' || destination === 'audio') return null;
		if (req.headers?.has?.('range')) return null;
		const target = typeof SF_DNR !== 'undefined' && SF_DNR.decodeProxiedUrl(req.url);
		const parsed = new URL(target || req.url);
		const { hostname: host, pathname } = parsed;
		if (
			host === 'challenges.cloudflare.com' ||
			pathname.startsWith('/cdn-cgi/challenge-platform')
		) {
			return 60000;
		}
		if (sfIsMediaFetch(req, parsed)) return null;
		if (
			method === 'GET' &&
			(destination === 'script' || (!destination && /\.m?js$/i.test(pathname))) &&
			((sfWithinHost(host, 'discord.com') && pathname.startsWith('/assets/')) ||
				sfWithinDomains(host, sfTikTokDomains) ||
				sfWithinHost(host, 'ttwstatic.com') ||
				sfWithinDomains(host, sfInstagramDomains))
		) {
			return 60000;
		}
		if (
			destination === '' &&
			(host === 'chatgpt.com' ||
				host.endsWith('.chatgpt.com') ||
				host === 'claude.ai' ||
				host.endsWith('.claude.ai') ||
				((host === 'duck.ai' || host === 'duckduckgo.com') && pathname.startsWith('/duckchat/')) ||
				host === 'gemini.google.com')
		) {
			return 300000;
		}
		return ROUTE_TIMEOUT_MS;
	} catch {
		return ROUTE_TIMEOUT_MS;
	}
}

// Discord's speculative style preload hashes the original CSS. Chrome reuses
// its failed integrity check for the rewritten stylesheet. Drop only the hint.
function sfDiscordStylePreload(hint) {
	const params = hint.slice(hint.indexOf('>') + 1);
	return (
		/;\s*rel\s*=\s*["']?preload["']?\s*(?:;|$)/i.test(params) &&
		/;\s*as\s*=\s*["']?style["']?\s*(?:;|$)/i.test(params) &&
		/;\s*integrity\s*=\s*["']?sha(?:256|384|512)-/i.test(params)
	);
}

function sfProxiedResponseHeaders(response, event) {
	try {
		// Speedtest's OneTrust region lookup parses every XHR load as JSON,
		// even a 403 HTML page. Its network-error handler already handles an
		// unavailable region. Never supply a guessed region or consent value.
		const req = event.request;
		if (
			response?.status === 403 && req.method === 'GET' && !req.destination &&
			/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type')) &&
			typeof SF_DNR !== 'undefined'
		) {
			const target = new URL(SF_DNR.decodeProxiedUrl(req.url));
			const initiator = new URL(req.url).searchParams.get('$io') || SF_DNR.decodeProxiedUrl(req.referrer);
			if (
				target.origin === 'https://geolocation.onetrust.com' &&
				target.pathname === '/cookieconsentpub/v1/geo/location' &&
				initiator && /^https:\/\/(?:www\.)?speedtest\.net$/.test(new URL(initiator).origin)
			) {
				response.body?.cancel().catch(() => {});
				return Response.error();
			}
		}
		if (!response || response.status !== 200 || response.type === 'opaque' || response.redirected) {
			return response;
		}
		const decoded = typeof SF_DNR !== 'undefined' && SF_DNR.decodeProxiedUrl(event.request.url);
		const url = new URL(decoded || event.request.url);
		let headers;
		if (
			decoded && sfWithinHost(url.hostname, 'discord.com') &&
			/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type'))
		) {
			const link = response.headers.get('link');
			if (!link) return response;
			// Split before the next <URL> so ordinary commas in URLs/titles survive.
			const hints = link.split(/,\s*(?=<)/);
			const kept = hints.filter(hint => !sfDiscordStylePreload(hint));
			if (kept.length === hints.length) return response;
			headers = new Headers(response.headers);
			if (kept.length) headers.set('link', kept.join(', '));
			else headers.delete('link');
		} else {
			// Rescue only generic WASM types for WebAssembly.instantiateStreaming.
			if (!url.pathname.toLowerCase().endsWith('.wasm')) return response;
			const current = (response.headers.get('content-type') || '').toLowerCase();
			if (current.includes('application/wasm')) return response;
			if (
				current &&
				!current.startsWith('text/plain') &&
				!current.startsWith('application/octet-stream')
			) return response;
			headers = new Headers(response.headers);
			headers.set('content-type', 'application/wasm');
		}
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers
		});
	} catch {
		return response;
	}
}

function routePlain(event) {
	let timer;
	let timedOut = false;
	const routed = Promise.resolve().then(() => $scramjetController.route(event));
	// A transport failure (e.g. libcurl "code 35: SSL connect error")
	// rejects routed through the controller RPC. Attach a noop catch so
	// a post-timeout rejection never surfaces as an unhandled SW error;
	// Promise.race below still observes pre-timeout rejections.
	routed.catch(() => {});
	routed
		.then(response => {
			if (timedOut) {
				try {
					response?.body?.cancel?.()?.catch?.(() => {});
				} catch {}
			}
		})
		.catch(() => {});
	const timeoutMs = routeTimeoutMsFor(event);
	const timeout = new Promise(resolve => {
		if (timeoutMs === null) return;
		timer = setTimeout(() => {
			timedOut = true;
			resolve(
				new Response(
					'Proxy service worker is reconnecting. Proxy request timed out. Please retry loading this page.',
					{
						status: 504,
						headers: {
							'cache-control': 'no-store',
							'content-type': 'text/plain; charset=utf-8'
						}
					}
				)
			);
		}, timeoutMs);
	});
	return Promise.race([routed, timeout])
		.finally(() => clearTimeout(timer))
		.then(response => {
			response = sfProxiedResponseHeaders(response, event);
			tapProxiedDownload(event, response);
			return response;
		})
		.catch(error => {
			if (event?.request?.signal?.aborted) {
				return new Response(null, {
					status: 499,
					headers: { 'cache-control': 'no-store' }
				});
			}
			// Transport/RPC failures must answer the fetch with a real
			// response instead of rejecting respondWith (which logs a
			// "Service Worker error" and shows a bare browser error).
			try {
				console.error(
					'[superfission] proxied request failed:',
					error?.message || error
				);
			} catch {}
			return new Response(
				'The proxy could not fetch that resource (connection failed). Please retry loading this page, or switch transport in Connection settings.',
				{
					status: 502,
					headers: {
						'cache-control': 'no-store',
						'content-type': 'text/plain; charset=utf-8'
					}
				}
			);
		});
}

function filenameFromDisposition(header) {
	try {
		const extended = /(?:^|;)\s*filename\*\s*=\s*([^;]+)/i.exec(header);
		if (extended) {
			const value = extended[1].trim();
			const firstQuote = value.indexOf("'");
			const secondQuote = value.indexOf("'", firstQuote + 1);
			if (firstQuote >= 0 && secondQuote > firstQuote) {
				const charset = value.slice(0, firstQuote) || "UTF-8";
				const encoded = value.slice(secondQuote + 1);
				try {
					if (/^utf-?8$/i.test(charset)) return decodeURIComponent(encoded).slice(0, 1024);
					const bytes = Uint8Array.from(
						(encoded.match(/%[0-9a-f]{2}/gi) || []).map(part => parseInt(part.slice(1), 16))
					);
					const decoded = new TextDecoder(charset).decode(bytes);
					if (decoded) return decoded.slice(0, 1024);
				} catch {}
			}
		}
		const plain = /(?:^|;)\s*filename\s*=\s*(?:"((?:\\.|[^"])*)"|([^;\s]+))/i.exec(header);
		if (plain) {
			const name = (plain[1] ?? plain[2] ?? "").replace(/\\(.)/g, "$1");
			return name ? name.slice(0, 1024) : null;
		}
	} catch {}
	return null;
}

// Record proxied-page downloads (attachment responses to navigations) into
// the workspace Downloads library. Headers only: the body stream is never
// touched, cloned, or awaited, and the broadcast never delays the response.
function tapProxiedDownload(event, response) {
	try {
		if (!response || response.status < 200 || response.status >= 300) return;
		const req = event.request;
		if (!req || req.mode !== "navigate") return;
		if (req.method !== "GET" && req.method !== "POST") return;
		if (req.headers?.has?.("range")) return;
		const disp = response.headers?.get?.("content-disposition");
		if (!disp || disp.split(";", 1)[0].trim().toLowerCase() !== "attachment") return;
		const message = {
			type: "superfission-download",
			proxiedUrl: req.url,
			filename: filenameFromDisposition(disp),
			mode: req.mode,
			destination: req.destination || ""
		};
		const broadcast = (async () => {
			try {
				const clients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
				for (const client of clients) {
					try { client.postMessage(message); } catch {}
				}
			} catch {}
		})();
		try { event.waitUntil?.(broadcast); } catch {}
	} catch {}
}

// Coalesce revive broadcasts: a document and its subresources can each hit an
// unregistered proxied prefix in the same burst, and every broadcast makes
// clients rebind their MessagePort (closing the previous one), which would
// orphan RPCs already in flight. One broadcast per burst is enough to wake
// every client; later fetches share the same wake-up.
let reviveBroadcastAt = 0;
let reviveBroadcastPromise = null;

function broadcastRevive() {
	const now = Date.now();
	if (reviveBroadcastPromise) return reviveBroadcastPromise;
	if (now - reviveBroadcastAt < 1000) return Promise.resolve();
	reviveBroadcastAt = now;
	reviveBroadcastPromise = (async () => {
		try {
			const windowClients = await self.clients.matchAll({
				includeUncontrolled: true,
				type: 'window'
			});
			for (const client of windowClients) {
				try {
					client.postMessage({
						$controller$swrevive: {},
						superfissionRevive: true
					});
				} catch {
					// Ignore clients that closed before receiving the revive ping.
				}
			}
		} catch {
			// Best-effort client wake-up; fall through to waiting briefly.
		} finally {
			reviveBroadcastPromise = null;
		}
	})();
	return reviveBroadcastPromise;
}

async function reviveAndRoute(event) {
	await broadcastRevive();

	if (!$scramjetController.shouldRoute(event)) {
		await new Promise(resolve => {
			let done = false;
			let timer;
			const finish = () => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				reviveWaiters.delete(check);
				resolve();
			};
			const check = () => {
				if ($scramjetController.shouldRoute(event)) finish();
			};
			reviveWaiters.add(check);
			timer = setTimeout(finish, 4000);
			check();
		});
	}

	if ($scramjetController.shouldRoute(event)) {
		return routeWithTimeout(event);
	}
	return new Response(
		'Proxy service worker is reconnecting. Please retry loading this page.',
		{
			status: 503,
			headers: {
				'cache-control': 'no-store',
				'content-type': 'text/plain; charset=utf-8'
			}
		}
	);
}

self.addEventListener('fetch', function (event) {
	const url = new URL(event.request.url);
	if (
		self.__catalogOrigin &&
		url.origin === self.location.origin &&
		(url.pathname.startsWith('/api/') ||
			url.pathname.startsWith('/packages/'))
	) {
		event.respondWith(marketplaceResponse(event));
		return;
	}
	if ($scramjetController.shouldRoute(event)) {
		event.respondWith(routeWithTimeout(event));
		return;
	}
	if (isProxiedFramePath(url)) {
		event.respondWith(reviveAndRoute(event));
		return;
	}
	if (isStaticAsset(event.request, url)) {
		event.respondWith(staticAssetResponse(event));
		return;
	}
	if (isPackageHtml(event.request, url))
		event.respondWith(packageHtmlResponse(event.request));
	else if (isPackageEntryDocument(event.request, url))
		event.respondWith(
			fetch(url.href, { cache: 'no-cache' }).then(plainDocumentResponse)
		);
});
