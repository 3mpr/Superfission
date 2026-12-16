// Soft anti-adblock support: detect when ad frames are collapsed or hidden by
// a blocker and show a dismissible notice. Content is never gated - the app
// stays fully usable - but visitors learn why ads are missing.

const DISMISS_KEY = 'superfission:adblock-notice-dismissed';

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
 * Wires the `[data-adblock-notice]` markup: re-checks after ad frames load,
 * shows the notice when ads are blocked, and remembers a dismissal for the
 * session. Returns a cleanup function.
 */
export function installAntiAdblock(): () => void {
	if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
	const notice = document.querySelector<HTMLElement>('[data-adblock-notice]');
	if (!notice) return () => {};
	let dismissed = false;
	try {
		dismissed = sessionStorage.getItem(DISMISS_KEY) === '1';
	} catch {
		// Storage may be unavailable; the notice still works for this page.
	}
	const setShown = (shown: boolean) => {
		notice.hidden = !shown;
	};
	if (dismissed) {
		setShown(false);
		return () => {};
	}
	notice.querySelector('[data-adblock-dismiss]')?.addEventListener('click', () => {
		dismissed = true;
		setShown(false);
		try {
			sessionStorage.setItem(DISMISS_KEY, '1');
		} catch {}
	});
	const timers: number[] = [];
	const check = () => {
		if (dismissed) return;
		setShown(adBlockDetected());
	};
	for (const delay of [1500, 4000, 8000]) timers.push(window.setTimeout(check, delay));
	const onLoad = () => timers.push(window.setTimeout(check, 600));
	for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>('sf-ad-unit iframe'))) {
		frame.addEventListener('load', onLoad);
	}
	return () => {
		for (const timer of timers) window.clearTimeout(timer);
		for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>('sf-ad-unit iframe'))) {
			frame.removeEventListener('load', onLoad);
		}
	};
}
