import type { ProxyTransport, RawHeaders } from "@mercuryworkshop/proxy-transports";

/**
 * Retry bodyless GET/HEAD requests once on transient transport failures.
 * The other transport is created lazily over the same Relay endpoint, and
 * the winning transport is remembered per host for the rest of the session.
 */

export type TransportFactory = () => Promise<ProxyTransport> | ProxyTransport;

export interface TransportFallbackInfo {
    url: string;
    host: string;
    error: unknown;
    from: "primary" | "fallback";
}

export interface TransportFallbackOptions {
    primaryType?: "libcurl" | "epoxy";
    isRetryable?: (error: unknown) => boolean;
    onFallback?: (info: TransportFallbackInfo) => void;
}

const RETRYABLE_CODES = new Set([7, 16, 35, 52, 55, 56, 92]);
const RETRYABLE_TEXT =
    /code 35\b|ssl|tls|handshake|certificate|x509|econnreset|connection reset|econnrefused|connect error|failed to connect|connection closed|websocket.*(fail|error)|send failure|recv failure/i;

/** Connection, TLS, and transfer failures worth retrying on the other transport. */
export function isRetryableTransportError(error: unknown): boolean {
    if (error && typeof error === "object") {
        const record = error as Record<string, unknown>;
        if (record.name === "AbortError") return false;
        const code = record.code ?? record.errno ?? record.curlCode;
        if (typeof code === "number" && RETRYABLE_CODES.has(code)) return true;
        if (typeof code === "string" && /^\d+$/.test(code) && RETRYABLE_CODES.has(Number(code))) return true;
    }
    const text = error instanceof Error ? error.message : String(error ?? "");
    // libcurl-js embeds the curl code in a TypeError rather than setting .code.
    const match = /\berror code (\d+)\b/i.exec(text);
    return (match !== null && RETRYABLE_CODES.has(Number(match[1]))) || RETRYABLE_TEXT.test(text);
}

type TransportRole = "primary" | "fallback";

// Ookla probes ISP-operated hosts, not just *.speedtest.net. Match the page
// and the measurement endpoint, rather than every WebSocket on port 8080.
function isSpeedtestSocket(url: URL, headers: RawHeaders): boolean {
    return url.protocol === "wss:" && url.pathname === "/ws" &&
        (url.port === "8080" || url.port === "5060") &&
        headers.some(([key, value]) => key.toLowerCase() === "origin" && /^https:\/\/(?:www\.)?speedtest\.net$/i.test(value));
}

export function wrapTransportWithFallback(
    primary: ProxyTransport,
    fallbackFactory: TransportFactory,
    options?: TransportFallbackOptions,
): ProxyTransport {
    const isRetryable = options?.isRetryable ?? isRetryableTransportError;
    let primaryInitPromise: Promise<void> | null = null;
    let fallbackPromise: Promise<ProxyTransport> | null = null;
    let fallbackInstance: ProxyTransport | null = null;
    const hostPreference = new Map<string, TransportRole>();

    const ensureFallback = (): Promise<ProxyTransport> => {
        if (!fallbackPromise) {
            fallbackPromise = (async () => {
                const instance = await fallbackFactory();
                await instance.init?.();
                fallbackInstance = instance;
                return instance;
            })();
            fallbackPromise.catch(() => {
                fallbackPromise = null;
                fallbackInstance = null;
            });
        }
        return fallbackPromise;
    };

    const libcurl: TransportRole = options?.primaryType === "epoxy" ? "fallback" : "primary";
    const epoxy: TransportRole = libcurl === "primary" ? "fallback" : "primary";
    const attemptOrder = (first: TransportRole): TransportRole[] =>
        first === "fallback" ? ["fallback", "primary"] : ["primary", "fallback"];

    const transportFor = async (role: TransportRole): Promise<ProxyTransport> =>
        role === "primary" ? primary : ensureFallback();

    const wrapped: ProxyTransport = {
        get ready(): boolean {
            return primary.ready;
        },
        async init(): Promise<void> {
            if (primary.ready) return;
            if (!primaryInitPromise) {
                let initializing: Promise<void>;
                initializing = Promise.resolve()
                    .then(() => primary.init())
                    .finally(() => {
                        if (primaryInitPromise === initializing) primaryInitPromise = null;
                    });
                primaryInitPromise = initializing;
            }
            await primaryInitPromise;
        },
        async request(remote, method, body, headers, signal) {
            const { href: url, hostname: host } = remote;
            // Start Duck.ai and its DuckDuckGo entry point (including /ac/)
            // on Epoxy. Waiting for curl's TLS error can exhaust the suggestion
            // budget, and a failed chat POST cannot safely be replayed.
            const duck = remote.protocol === "https:" &&
                (host === "duck.ai" || host === "duckduckgo.com" || host === "www.duckduckgo.com");
            const order = attemptOrder(hostPreference.get(host) ?? (duck ? epoxy : "primary"));
            const replayable = body == null && /^(GET|HEAD)$/i.test(method);
            let lastError: unknown;
            for (let index = 0; index < order.length; index += 1) {
                const role = order[index];
                signal?.throwIfAborted();
                let candidate: ProxyTransport | undefined;
                try {
                    candidate = await transportFor(role);
                    signal?.throwIfAborted();
                    const response = await candidate.request(remote, method, body, headers, signal);
                    if (role !== order[0] && host && response.status >= 200 && response.status < 400) {
                        hostPreference.set(host, role);
                    }
                    return response;
                } catch (error) {
                    lastError = error;
                    const isLast = index === order.length - 1;
                    if (isLast || signal?.aborted || (error as Error)?.name === "AbortError") {
                        throw error;
                    }
                    // If loading the preferred module failed, nothing was sent.
                    if (candidate && (!replayable || !isRetryable(error))) throw error;
                    try {
                        options?.onFallback?.({ url, host, error, from: role });
                    } catch {
                        // Observer errors must not break the fallback path.
                    }
                }
            }
            throw lastError ?? new Error("Transport request failed");
        },
        connect(url, protocols, headers, onopen, onmessage, onclose, onerror) {
            // Epoxy can receive 404 instead of 101 on Ookla upgrades. Use
            // curl for these probes, even when Epoxy is the HTTP default.
            const speedtest = isSpeedtestSocket(url, headers);
            const host = url.hostname;
            const order = attemptOrder(speedtest ? libcurl : (hostPreference.get(host) ?? "primary"));
            type Handle = ReturnType<ProxyTransport["connect"]>;
            let current: Handle | null = null;
            let opened = false;
            let attempt = 0;
            let ended = false;
            let closedByCaller = false;
            let timer: ReturnType<typeof setTimeout> | undefined;
            const pendingSends: Array<Parameters<Handle[0]>[0]> = [];
            const finish = (code: number, reason: string) => {
                if (ended) return;
                ended = true;
                clearTimeout(timer);
                pendingSends.length = 0;
                onclose(code, reason);
            };
            const flush = () => {
                if (!opened || !current || ended || closedByCaller) return;
                for (const data of pendingSends.splice(0)) current[0](data);
            };
            const start = (index: number): void => {
                attempt = index;
                current = null;
                const role = order[index];
                const active = () => attempt === index && !ended && !closedByCaller;
                const fail = (error: unknown, initFailed = false) => {
                    if (!active()) return;
                    clearTimeout(timer);
                    // Libcurl's adapter logs the actual code but calls onerror("").
                    if (!opened && index === 0 && (initFailed || error === "" || isRetryable(error))) {
                        try { options?.onFallback?.({ url: url.href, host, error, from: role }); } catch {}
                        start(1);
                        return;
                    }
                    onerror(error instanceof Error ? error.message : String(error));
                    // The controller resolves the upgrade RPC once. After open,
                    // only a close notification reaches the page. Never replay
                    // a running measurement or its data on another connection.
                    finish(1006, "");
                };
                const connect = (candidate: ProxyTransport) => {
                    if (!active()) return;
                    // curl 2.0.6 may never call either callback on a failed
                    // upgrade. Bound the probe, never the measurement itself.
                    if (speedtest) {
                        timer = setTimeout(() => {
                            if (!active() || opened) return;
                            const stalled = current;
                            fail("WebSocket handshake timed out");
                            try { stalled?.[1](1000, ""); } catch {}
                        }, 10000);
                    }
                    const handle = candidate.connect(url, protocols, headers, (protocol, extensions) => {
                        if (!active() || opened) return;
                        clearTimeout(timer);
                        opened = true;
                        if (index && host && !speedtest) hostPreference.set(host, role);
                        onopen(protocol, extensions);
                        flush();
                    }, data => {
                        if (active() && opened) onmessage(data);
                    }, (code, reason) => {
                        if (attempt !== index || ended) return;
                        if (!opened && !closedByCaller) fail("Connection closed");
                        else finish(code, reason);
                    }, fail);
                    if (active()) {
                        current = handle;
                        flush();
                    }
                };
                const candidate = role === "primary" ? primary : fallbackInstance;
                if (candidate) {
                    try { connect(candidate); } catch (error) { fail(error); }
                } else {
                    void ensureFallback().then(connect, error => fail(error, true)).catch(fail);
                }
            };
            start(0);
            const send = (data: Parameters<Handle[0]>[0]) => {
                if (ended || closedByCaller) return;
                if (!opened || !current) {
                    pendingSends.push(data);
                    return;
                }
                current[0](data);
            };
            const close = (code: number, reason: string) => {
                if (ended || closedByCaller) return;
                closedByCaller = true;
                pendingSends.length = 0;
                if (!opened) {
                    onerror("Closed before opening");
                    finish(code, reason);
                }
                current?.[1](code, reason);
            };
            return [send, close];
        },
    };
    return wrapped;
}
