// Public fallback used when the serving host has no same-origin /wisp/ relay.
// The Node server (with wisp enabled), Cloudflare Pages Functions, and other
// self-hosted deployments prefer their own `/wisp/` endpoint first.
export const DEFAULT_REMOTE_WISP = 'wss://wisp.freewisp.org/';

/** Resolve the serving origin's built-in Wisp endpoint, if the page is HTTP(S). */
export function sameOriginWispUrl(locationHref?: string): string | null {
	const href = locationHref ?? (typeof location !== 'undefined' ? location.href : '');
	if (!href) return null;
	try {
		const url = new URL(href);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
		url.pathname = '/wisp/';
		url.search = '';
		url.hash = '';
		return url.href;
	} catch {
		return null;
	}
}

/** Ordered candidates for the "default" selection: built-in relay, then remote. */
export function defaultWispCandidates(
	remoteDefault = DEFAULT_REMOTE_WISP,
	locationHref?: string
): string[] {
	const candidates = [sameOriginWispUrl(locationHref), remoteDefault];
	return candidates.filter(
		(value, index, list): value is string =>
			Boolean(value) && list.indexOf(value) === index
	);
}

export function chooseWispServer(saved: string | null | undefined): string {
	return saved || 'default';
}

export async function resolveWispCandidates(
	candidates: string[],
	ping: (url: string) => Promise<boolean>,
	generate: () => Promise<string>,
	saveSelection: (choice: string) => void
): Promise<string> {
	for (const candidate of candidates) {
		if (candidate && (await ping(candidate))) return candidate;
	}
	const generatedUrl = await generate();
	saveSelection('generated');
	return generatedUrl;
}

export async function resolveDefaultWisp(
	coreUrl: string,
	ping: (url: string) => Promise<boolean>,
	generate: () => Promise<string>,
	saveSelection: (choice: string) => void,
	fallbacks: string[] = []
): Promise<string> {
	return resolveWispCandidates(
		[coreUrl, ...fallbacks],
		ping,
		generate,
		saveSelection
	);
}
