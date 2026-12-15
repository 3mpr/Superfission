import { handle } from '@cryosleep/wisp/workers';

const TEXT_HEADERS = { 'content-type': 'text/plain; charset=utf-8' };

// Cloudflare Pages Function behind the built-in /wisp/ endpoint. The browser's
// "default" Wisp selection probes this same-origin relay first, so a Pages
// deployment proxies through its own Worker instead of the public fallback.
export function handleWispRequest(request) {
	const url = new URL(request.url);
	if (url.pathname !== '/wisp' && url.pathname !== '/wisp/') {
		return new Response('Not found\n', { status: 404, headers: TEXT_HEADERS });
	}

	// Browsers always attach Origin to WebSocket upgrades. Refuse cross-origin
	// pages so this deployment cannot be used as an open relay by other sites.
	const origin = request.headers.get('origin');
	if (origin) {
		let originHost = '';
		try {
			originHost = new URL(origin).host;
		} catch {
			return new Response('Forbidden\n', { status: 403, headers: TEXT_HEADERS });
		}
		if (originHost !== url.host) {
			return new Response('Forbidden\n', { status: 403, headers: TEXT_HEADERS });
		}
	}

	return handle(request);
}
