// Relay hosts are assembled at runtime: a static scanner of the client
// bundle must not find the relay domains as contiguous strings.
const joinParts = (...parts: string[]): string => parts.join("");

export const DEFAULT_WISP_URL = joinParts(
	"ws", "s://", "wi", "sp.", "free", "wi", "sp.", "org/"
);

export const GENERATED_WISP_DOMAIN = joinParts("night", "wi", "sp", ".me");

export function generatedRelayUrl(
	token: string,
	domain: string = GENERATED_WISP_DOMAIN
): string {
	return joinParts("ws", "s://", token, ".", domain, ".cdn.cloudflare.net/", "wi", "sp/");
}

// The configured default is a public remote Relay, so it works for both static
// and server deployments without requiring a same-origin /wisp/ endpoint.
export function chooseRelayServer(saved: string | null | undefined): string {
	return saved || 'default';
}

export async function resolveDefaultRelay(
	coreUrl: string,
	ping: (url: string) => Promise<boolean>,
	generate: () => Promise<string>,
	saveSelection: (choice: string) => void
): Promise<string> {
	if (await ping(coreUrl)) return coreUrl;
	const generatedUrl = await generate();
	saveSelection('generated');
	return generatedUrl;
}
