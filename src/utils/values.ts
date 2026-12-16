import { defaultStore } from "./storage"
import {
    DEFAULT_WISP_URL,
    GENERATED_WISP_DOMAIN,
    chooseRelayServer,
    generatedRelayUrl,
    resolveDefaultRelay
} from "./wispDefault";

type cloaks = "default" | "google" | "wikipedia" | "canvas" | "classroom" | "powerschool";

// Where all of our values like Search Engines, RelayServers & SupportedSites live.
const SearchEngines: Record<string, string> = {
    ddg: "https://duckduckgo.com/?q=%s",
    //google: "https://google.com/search?q=%s",
    bing: "https://bing.com/search?q=%s"
}

const RelayServers: Record<string, string> = {
    "default": DEFAULT_WISP_URL
}

async function getCustomRelayUrl(): Promise<string | null> {
    return defaultStore.getVal("customRelayUrl");
}

// ---------------------------------------------------------------------------
// Generatable wisp servers
//
// When the serving host has no `/wisp/` endpoint of its own (e.g. a static
// deploy), Nebula can generate a fresh, Cloudflare-fronted nightwisp endpoint
// client-side and validate it before use. Mirrors the generator used by the
// shoestring bootloader.
// ---------------------------------------------------------------------------
const WISP_GEN_DOMAINS: readonly string[] = [GENERATED_WISP_DOMAIN];

function genRelayServer(): string {
    const rand = Array.from(crypto.getRandomValues(new Uint8Array(16)))
        .map((b) => b.toString(36))
        .join("")
        .substring(0, 32);
    const domain = WISP_GEN_DOMAINS[Math.floor(Math.random() * WISP_GEN_DOMAINS.length)];
    return generatedRelayUrl(rand, domain);
}

function wsPing(server: string, timeout = 5000): Promise<boolean> {
    return new Promise((resolve) => {
        let done = false;
        let ws: WebSocket | undefined;
        const finish = (ok: boolean) => {
            if (done) return;
            done = true;
            try { ws?.close(); } catch { /* noop */ }
            resolve(ok);
        };
        try {
            ws = new WebSocket(server);
        } catch {
            return resolve(false);
        }
        ws.addEventListener("open", () => finish(true));
        ws.addEventListener("message", () => finish(true));
        ws.addEventListener("error", () => finish(false));
        setTimeout(() => finish(false), timeout);
    });
}

// Try a few random generated endpoints, returning the first that connects.
async function resolveGeneratedRelay(attempts = 5): Promise<string> {
    for (let i = 0; i < attempts; i++) {
        const candidate = genRelayServer();
        if (await wsPing(candidate)) return candidate;
    }
    throw new Error("[wisp] no live generated wisp server found");
}

// Resolve the wisp URL for a stored selection key
// ("default" | "custom" | "generated"). Async because "generated" validates a
// live endpoint before returning it.
async function resolveRelayServer(key: string | null | undefined): Promise<string> {
    const selected = chooseRelayServer(key);
    if (selected === "generated") return resolveGeneratedRelay();
    if (selected === "default") {
        return resolveDefaultRelay(RelayServers.default, wsPing, resolveGeneratedRelay,
            (choice) => defaultStore.setVal(SettingsVals.proxy.wispServer, choice));
    }
    const value = selected === "custom" ? await getCustomRelayUrl() : RelayServers[selected];
    return value || RelayServers.default;
}

function preferredRelayServer(saved: string | null | undefined): string {
    return chooseRelayServer(saved);
}

interface SettingsVals {
    i18n: {
        lang: "selectedLanguage",
        languages: {
            en: string,
            jp: string
        }
    },
    proxy: {
      searchEngine: string,
      wispServer: string,
      userAgent: string,
        transport: {
            key: string,
            available: { 
                epoxy: string; 
                libcurl: string;
            }
        },
    },
    tab: {
        cloak: string;
        ab: string;
    },
    marketPlace: {
        themes: string;
        plugins: string;
        appearance: {
            video: string;
            image: string;
            theme: {
                payload: string;
                name: string;
            }
        }
    }
}
/**
    * This object allows us to access things such as the wisp server url and other things that aren't just one offs
*/
const SettingsVals: SettingsVals = {
    i18n: {
        lang: "selectedLanguage",
        languages: {
            en: "en_US",
            jp: "jp"
        }
    },
  proxy: {
      searchEngine: "searchEngine",
      wispServer: "wispServer",
      userAgent: "proxyUserAgent",
        transport: {
            key: "transport",
            available: {
                epoxy: "epoxy",
                libcurl: "libcurl"
            }
        }
    },
    tab: {
        cloak: "cloak",
        ab: "aboutblank"
    },
    marketPlace: {
        themes: "themes",
        plugins: "plugins",
        appearance: {
            video: "video",
            image: "image",
            theme: {
                name: "themeName",
                payload: "themePayload"
            }
        }
    }
}

export { SearchEngines, RelayServers, SettingsVals, genRelayServer, resolveGeneratedRelay, resolveRelayServer, preferredRelayServer, getCustomRelayUrl, type cloaks }
