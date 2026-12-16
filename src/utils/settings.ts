import { defaultStore } from "./storage";
import { SettingsVals, RelayServers, preferredRelayServer } from "./values";
import { Marketplace } from "./marketplace";
import { SW } from "./serviceWorker";
import { appIndexCloakUrl, escapeHtmlAttribute } from "./blankCloak";

// Settings pages can run inside the workspace iframe (sf://tab). The cloak is
// meant to leave the whole browser page on the redirect target, so navigate
// the top-level document when it is same-origin and fall back otherwise.
function redirectWholePage(target: string): void {
    try {
        (window.top ?? window).location.replace(target);
    } catch {
        window.location.replace(target);
    }
}

const tab = {
    ab: (redirect: string) => {
        const win = window.open();
        if (!win) return;
        const browserUrl = appIndexCloakUrl(window.location.href);
        // The blank cloak window must never carry the app name.
        win.document.title = "";
        const iframe = win.document.createElement("iframe") as HTMLIFrameElement;
        iframe.name = "superfission-embed";
        iframe.title = "Superfission browser";
        win.document.body.setAttribute('style', 'margin: 0; height: 100vh; width: 100%;');
        iframe.setAttribute('style', 'border: none; width: 100%; height: 100%; margin: 0;');
        iframe.src = browserUrl;
        win.document.body.appendChild(iframe);
        redirectWholePage(redirect);
    },
    blob: (redirect: string) => {
        const win = window.open();
        if (!win) return;
        const browserUrl = escapeHtmlAttribute(appIndexCloakUrl(window.location.href));
        redirectWholePage(redirect);
        const content = `
        <!DOCTYPE html>
        <html>
            <head>
                <title></title>
                <style type="text/css">
                    body, html {
                        margin: 0;
                        padding: 0;
                        height: 100%;
                        width: 100%;
                        overflow: hidden;
                    }
                </style>
            </head>
            <body>
                <iframe name="superfission-embed" title="Superfission browser" style="border: none; width: 100%; height: 100%;" src="${browserUrl}"></iframe>
            </body>
        </html>
    `;
        const blob = new Blob([content], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        win.location.href = url;

    },
    cloak: async (cloak: string) => {
        const fElem = document.getElementById("favicon")! as HTMLLinkElement;
        if (cloak !== "reset") await defaultStore.setVal(SettingsVals.tab.cloak, cloak);
        const c = (title: string, href: string) => {
            document.title = title;
            fElem.href = href;
            try { localStorage.setItem("superfission-cloak-seen", "1"); } catch {}
        }
        switch (cloak) {
            case "google": {
                c("Google", "/cloaks/google.png");
                break;
            }
            case "wikipedia": {
                c("Wikipedia", "/cloaks/wikipedia.ico");
                break;
            }
            case "canvas": {
                c("Dashboard", "/cloaks/canvas.ico");
                break;
            }
            case "classroom": {
                c("Home", "/cloaks/classroom.png");
                break;
            }
            case "powerschool": {
                c("PowerSchool", "/cloaks/ps.ico");
                break;
            }
            case "reset": {
                await defaultStore.setVal(SettingsVals.tab.cloak, "default");
                document.title = "Superfission";
                fElem.href = "/favicon.svg";
                try { localStorage.removeItem("superfission-cloak-seen"); } catch {}
                return;
            }
            default: {
                return;
            }
        }
    }
}

const proxy = {
    searchEngine: async (s: string) => {
        await defaultStore.setVal(SettingsVals.proxy.searchEngine, s);
    },
    wisp: async (s: string) => {
        await defaultStore.setVal(SettingsVals.proxy.wispServer, s);
    },
    transport: async (t: "libcurl" | "epoxy") => {
        await defaultStore.setVal(SettingsVals.proxy.transport.key, t);
    }
}

async function* initDefaults() {
    const engine = await defaultStore.getVal(SettingsVals.proxy.searchEngine);
    yield proxy.searchEngine(engine || "ddg");
    yield proxy.wisp(preferredRelayServer(await defaultStore.getVal(SettingsVals.proxy.wispServer)));
    const transport = await defaultStore.getVal(SettingsVals.proxy.transport.key);
    yield proxy.transport(transport ? transport as "libcurl" | "epoxy" : "libcurl");
    // Cloaks apply on the first visit only; afterwards pages load uncloaked.
    try {
        const cloak = await defaultStore.getVal(SettingsVals.tab.cloak);
        if (cloak && cloak !== "default" && !localStorage.getItem("superfission-cloak-seen")) {
            yield tab.cloak(cloak);
        }
        const abMode = await defaultStore.getVal(SettingsVals.tab.ab);
        if (abMode && !localStorage.getItem("superfission-blank-seen")) {
            localStorage.setItem("superfission-blank-seen", "1");
            if (abMode === "blob") tab.blob("https://www.google.com");
            else tab.ab("https://www.google.com");
        }
    } catch {
        // Storage unavailable: skip first-visit cloaking.
    }
}

const Settings = {
    tab,
    proxy,
    initDefaults
}

export { Settings };
