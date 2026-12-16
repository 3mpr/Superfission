// Anti-adblock gate: when a blocker is detected the proxy UI asks the visitor
// to disable it before continuing, because ads fund the site. Detection looks
// at real ad frames (a cosmetic filter collapses them to no box) plus a
// classic bait element. The gate itself is created at runtime inside a closed
// shadow root on a randomly named host, so cosmetic filter lists have no
// stable selector to hide it, and it is rebuilt whenever it disappears. It
// never runs inside embedded sub-frames where the top-level document already
// owns the gate.

/** True when a visible ad frame has been collapsed to no box at all. */
export function adFrameCollapsed(frame: HTMLIFrameElement): boolean {
	if (frame.getClientRects().length === 0) return true;
	return frame.getBoundingClientRect().height === 0;
}

/**
 * True when an ad unit is visible but its iframe has no box, which is what
 * cosmetic ad filters do after the frame loads. Units hidden by our own
 * responsive layout are skipped, not reported as blocked.
 */
export function adUnitsBlocked(root: ParentNode = document): boolean {
	const units = Array.from(root.querySelectorAll<HTMLElement>('sf-ad-unit'));
	for (const unit of units) {
		if (unit.getClientRects().length === 0) continue;
		const frame = unit.querySelector<HTMLIFrameElement>('iframe');
		if (!frame) continue;
		if (adFrameCollapsed(frame)) return true;
	}
	return false;
}

/** Classic bait element: cosmetic filter lists hide these class names. */
export function baitElementBlocked(): boolean {
	if (typeof document === 'undefined') return false;
	const bait = document.createElement('div');
	bait.className = 'adsbox ad-banner ad-placement';
	bait.setAttribute('aria-hidden', 'true');
	bait.style.cssText =
		'position:absolute;left:-9999px;top:-9999px;width:300px;height:250px;pointer-events:none;';
	document.body.appendChild(bait);
	const style = getComputedStyle(bait);
	const blocked =
		bait.offsetHeight === 0 ||
		style.display === 'none' ||
		style.visibility === 'hidden' ||
		style.opacity === '0';
	bait.remove();
	return blocked;
}

export function adBlockDetected(root: ParentNode = document): boolean {
	return adUnitsBlocked(root) || baitElementBlocked();
}

/**
 * Progressive "continue without ads" prompts. The gate is strongly suggested:
 * leaving it takes three deliberate clicks, and the choice is remembered for
 * the browser session.
 */
export const CONTINUE_PROMPTS = [
	'Continue without ads',
	'Ads fund Superfission. Continue anyway?',
	'Last chance: continue without ads?'
] as const;

export function continuePrompt(stage: number): {
	label: string;
	next: number;
	done: boolean;
} {
	const index = Math.max(0, Math.min(Math.floor(stage), CONTINUE_PROMPTS.length));
	if (index >= CONTINUE_PROMPTS.length) return { label: '', next: index, done: true };
	const next = index + 1;
	return { label: CONTINUE_PROMPTS[index], next, done: next >= CONTINUE_PROMPTS.length };
}

const BYPASS_KEY = 'superfission:adblock-bypass';
const BYPASS_STAGE_KEY = 'superfission:adblock-bypass-stage';

const GATE_Z_INDEX = '2147483000';

function randomToken(length = 10): string {
	const characters = 'abcdefghijklmnopqrstuvwxyz';
	let out = '';
	try {
		const bytes = crypto.getRandomValues(new Uint8Array(length));
		for (const byte of bytes) out += characters[byte % characters.length];
	} catch {
		for (let index = 0; index < length; index++) {
			out += characters[Math.floor(Math.random() * characters.length)];
		}
	}
	return out;
}

/** Markup rendered inside the gate's shadow root (never in the page source). */
export function gateMarkup(): string {
	return `
		<style>
			:host { all: initial; }
			.overlay {
				position: fixed; inset: 0; display: grid; place-items: center;
				padding: 16px; background: rgb(5 7 13 / 82%);
				backdrop-filter: blur(6px);
				font: 400 14px/1.5 system-ui, sans-serif; color: #edf2ff;
			}
			.card {
				width: min(440px, 100%); padding: 28px; box-sizing: border-box;
				border: 1px solid rgb(255 255 255 / 16%); border-radius: 18px;
				background: #1d222e; text-align: center;
				box-shadow: 0 18px 54px rgb(0 0 0 / 45%);
			}
			h2 { margin: 0 0 10px; font-size: 18px; font-weight: 650; }
			p { margin: 0; color: #c3cad8; font-size: 13px; line-height: 1.6; }
			button {
				min-height: 40px; margin-top: 18px; padding: 8px 20px; border: 0;
				border-radius: 999px; background: #7cc4ff; color: #10151c;
				font: inherit; font-weight: 650; cursor: pointer;
			}
			button:hover { filter: brightness(1.08); }
			.continue {
				display: block; margin: 10px auto 0; padding: 4px 8px;
				border: 0; background: transparent; color: #c3cad8;
				font-weight: 500; text-decoration: underline; text-underline-offset: 3px;
			}
			.continue:hover { color: #edf2ff; filter: none; }
			.status { min-height: 1.5em; margin-top: 12px; font-size: 12px; }
		</style>
		<div class="overlay">
			<div class="card" role="alertdialog" aria-modal="true" aria-labelledby="gate-title" aria-describedby="gate-body">
				<h2 id="gate-title">Please disable your ad blocker</h2>
				<p id="gate-body">Ads are how Superfission stays online. Disable your ad blocker (or allow this site), then try again.</p>
				<button type="button" data-adblock-retry>I disabled it - try again</button>
				<button type="button" class="continue" data-adblock-continue>Continue without ads</button>
				<p class="status" data-adblock-status role="status" aria-live="polite"></p>
			</div>
		</div>
	`;
}

export interface AdblockGate {
	host: HTMLElement;
	root: ShadowRoot;
	visible(): boolean;
	destroy(): void;
}

/** True while the gate host is attached and not hidden or collapsed. */
export function hostVisible(host: HTMLElement): boolean {
	if (!host.isConnected) return false;
	const view = host.ownerDocument?.defaultView;
	const style = view ? view.getComputedStyle(host) : getComputedStyle(host);
	const opacity = style.opacity;
	if (
		style.display === 'none' ||
		style.visibility === 'hidden' ||
		(opacity !== '' && Number(opacity) === 0)
	) {
		return false;
	}
	const rect = host.getBoundingClientRect();
	return rect.width > 0 && rect.height > 0;
}

/**
 * Creates the gate on a randomly named host with a closed shadow root so
 * cosmetic filters cannot target or style its contents.
 */
export function createAdblockGate(
	doc: Document = document,
	mode: ShadowRootMode = 'closed'
): AdblockGate {
	const host = doc.createElement(`x-${randomToken(10)}`);
	host.style.cssText = `position:fixed;inset:0;z-index:${GATE_Z_INDEX};display:block;`;
	const root = host.attachShadow({ mode });
	root.innerHTML = gateMarkup();
	(doc.documentElement ?? doc.body).appendChild(host);
	return {
		host,
		root,
		visible: () => hostVisible(host),
		destroy: () => host.remove()
	};
}

/**
 * Installs the gate: while a blocker is detected it stays on screen, is
 * rebuilt if a filter hides or removes it, and disappears once ads load.
 * Returns a cleanup function.
 */
let installedCleanup: (() => void) | null = null;

export function installAntiAdblock(): () => void {
	if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
	// One gate per document, however often the layout script re-runs.
	if (installedCleanup) return installedCleanup;
	// Embedded settings frames share the top document's gate.
	if (window.top !== window) return () => {};
	let bypassed = false;
	let stage = 0;
	try {
		bypassed = sessionStorage.getItem(BYPASS_KEY) === '1';
		stage = Number(sessionStorage.getItem(BYPASS_STAGE_KEY) || 0) || 0;
	} catch {
		// Storage may be unavailable; the gate still works for this page.
	}
	if (!bypassed && stage >= CONTINUE_PROMPTS.length) stage = 0;

	let gate: AdblockGate | null = null;
	let disposed = false;
	const status = () => gate?.root.querySelector<HTMLElement>('[data-adblock-status]') ?? null;
	const renderContinue = () => {
		const button = gate?.root.querySelector<HTMLButtonElement>('[data-adblock-continue]');
		if (button) button.textContent = continuePrompt(stage).label;
	};
	const continueHandler = () => {
		const prompt = continuePrompt(stage);
		stage = prompt.next;
		if (prompt.done) {
			bypassed = true;
			dropGate();
			try {
				sessionStorage.setItem(BYPASS_KEY, '1');
			} catch {}
			return;
		}
		try {
			sessionStorage.setItem(BYPASS_STAGE_KEY, String(stage));
		} catch {}
		renderContinue();
	};
	const retryHandler = () => {
		const before = status();
		if (before) before.textContent = 'Checking again…';
		window.setTimeout(() => {
			check();
			const after = status();
			if (gate && after) {
				after.textContent =
					'Still detecting an ad blocker. Disable it (or allow this site) and try again.';
			}
		}, 400);
	};
	function ensureGate() {
		if (gate && gate.visible()) return;
		gate?.destroy();
		gate = null;
		try {
			gate = createAdblockGate(document, 'closed');
		} catch {
			return;
		}
		renderContinue();
		gate.root.querySelector('[data-adblock-retry]')?.addEventListener('click', retryHandler);
		gate.root.querySelector('[data-adblock-continue]')?.addEventListener('click', continueHandler);
	}
	function dropGate() {
		gate?.destroy();
		gate = null;
	}
	function check() {
		if (disposed || bypassed) return;
		if (adBlockDetected()) ensureGate();
		else dropGate();
	}

	const timers = [1200, 3000, 6000].map(delay => window.setTimeout(check, delay));
	// Keeps the gate up (and rebuilt if hidden) until the blocker goes away.
	const interval = window.setInterval(check, 1500);
	const onLoad = () => window.setTimeout(check, 400);
	const frames = Array.from(document.querySelectorAll<HTMLIFrameElement>('sf-ad-unit iframe'));
	for (const frame of frames) frame.addEventListener('load', onLoad);
	const cleanup = () => {
		disposed = true;
		for (const timer of timers) window.clearTimeout(timer);
		window.clearInterval(interval);
		for (const frame of frames) frame.removeEventListener('load', onLoad);
		dropGate();
		installedCleanup = null;
	};
	installedCleanup = cleanup;
	return cleanup;
}
