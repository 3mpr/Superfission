// Anti-adblock gate: when a blocker is detected the proxy UI asks the visitor
// to disable it before continuing, because ads fund the site. Detection looks
// at real ad frames (a cosmetic filter collapses them to no box) plus a
// classic bait element. The gate re-checks periodically and disappears as
// soon as ads can load, and it never runs inside embedded sub-frames where the
// top-level document already owns the gate.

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

/**
 * Wires the `[data-adblock-notice]` gate element: shows it while a blocker is
 * detected and hides it once ads load again. Returns a cleanup function.
 */
export function installAntiAdblock(): () => void {
	if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
	// Embedded settings frames share the top document's gate.
	if (window.top !== window) return () => {};
	const notice = document.querySelector<HTMLElement>('[data-adblock-notice]');
	if (!notice) return () => {};
	const status = notice.querySelector<HTMLElement>('[data-adblock-status]');
	const retry = notice.querySelector<HTMLButtonElement>('[data-adblock-retry]');
	const continueButton = notice.querySelector<HTMLButtonElement>('[data-adblock-continue]');
	let bypassed = false;
	let stage = 0;
	try {
		bypassed = sessionStorage.getItem(BYPASS_KEY) === '1';
		stage = Number(sessionStorage.getItem(BYPASS_STAGE_KEY) || 0) || 0;
	} catch {
		// Storage may be unavailable; the gate still works for this page.
	}
	if (!bypassed && stage >= CONTINUE_PROMPTS.length) stage = 0;
	const renderContinue = () => {
		if (!continueButton) return;
		const prompt = continuePrompt(stage);
		continueButton.textContent = prompt.label;
	};
	renderContinue();
	continueButton?.addEventListener('click', () => {
		const prompt = continuePrompt(stage);
		stage = prompt.next;
		if (prompt.done) {
			bypassed = true;
			notice.hidden = true;
			try {
				sessionStorage.setItem(BYPASS_KEY, '1');
			} catch {}
			return;
		}
		try {
			sessionStorage.setItem(BYPASS_STAGE_KEY, String(stage));
		} catch {}
		renderContinue();
	});
	let shown = false;
	let disposed = false;
	const check = () => {
		if (disposed || bypassed) return;
		const blocked = adBlockDetected();
		notice.hidden = !blocked;
		shown = blocked;
		if (!blocked && status) status.textContent = '';
	};
	const retryHandler = () => {
		if (status) status.textContent = 'Checking again…';
		window.setTimeout(() => {
			check();
			if (shown && status) {
				status.textContent =
					'Still detecting an ad blocker. Disable it (or allow this site) and try again.';
			}
		}, 400);
	};
	retry?.addEventListener('click', retryHandler);
	const timers = [1500, 4000, 8000].map(delay => window.setTimeout(check, delay));
	// While the gate is up, keep checking so turning the blocker off clears it.
	const interval = window.setInterval(check, 2500);
	const onLoad = () => window.setTimeout(check, 600);
	const frames = Array.from(document.querySelectorAll<HTMLIFrameElement>('sf-ad-unit iframe'));
	for (const frame of frames) frame.addEventListener('load', onLoad);
	return () => {
		disposed = true;
		for (const timer of timers) window.clearTimeout(timer);
		window.clearInterval(interval);
		retry?.removeEventListener('click', retryHandler);
		for (const frame of frames) frame.removeEventListener('load', onLoad);
	};
}
