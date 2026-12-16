// Clean-room implementation of the HTML-Guard approach
// (https://github.com/DosX-dev/HTML-Guard): protect a web application from
// casual source copying with DOM noise, optional UI protections and dynamic
// resource loading. Ad units are always excluded so ads keep rendering.

export const GUARD_ATTRIBUTE = 'html-guard-attribute';

/**
 * Regions that must never be obfuscated or protected: ad units and the proxy
 * chrome that hosts them. Anything inside these matches via closest().
 */
export const AD_EXCLUSIONS = [
	'sf-ad-unit',
	'[data-aads-slot]',
	'[data-ad-slot]',
	'.workspace-newtab-ads',
	'.workspace-newtab-ad',
	'.workspace-newtab-ad-footer',
	'.workspace-library-ad',
	'.ai-ad',
	'.settings-ad',
	'.settings-nav-ad'
] as const;

export interface ObfuscateOptions {
	/** Selectors that are left untouched (defaults to AD_EXCLUSIONS). */
	exclude?: string[];
	commentRange?: [number, number];
	classRange?: [number, number];
	attributeRange?: [number, number];
	idRange?: [number, number];
	/** Mark processed elements so later passes only visit new ones. */
	mark?: boolean;
	/** Injectable randomness, for deterministic tests. */
	random?: () => number;
}

function randomInt(random: () => number, min: number, max: number): number {
	if (min > max) throw new RangeError('min > max');
	return Math.floor(random() * (max - min + 1)) + min;
}

function randomString(random: () => number, min: number, max: number): string {
	const characters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
	let out = '';
	for (let index = 0, length = randomInt(random, min, max); index < length; index++) {
		out += characters[randomInt(random, 0, characters.length - 1)];
	}
	return out;
}

function documentFor(root: ParentNode): Document {
	if (root.nodeType === 9) return root as Document;
	return (root as Element).ownerDocument ?? document;
}

function matchesExcluded(element: Element, selectors: string[]): boolean {
	for (const selector of selectors) {
		try {
			if (element.closest(selector) !== null) return true;
		} catch {
			// Invalid selector: ignore it rather than break the pass.
		}
	}
	return false;
}

/**
 * Adds HTML-Guard noise to every element that has not been guarded yet: junk
 * comments before it, a fake id when missing, junk classes and attributes,
 * and the guard marker. Existing ids, classes and attributes are preserved,
 * and ad units are skipped entirely. Returns the number of elements touched.
 */
export function obfuscatePageSource(
	root: ParentNode = document,
	options: ObfuscateOptions = {}
): number {
	const exclude = options.exclude ?? [...AD_EXCLUSIONS];
	const random = options.random ?? Math.random;
	const commentRange = options.commentRange ?? [5, 15];
	const classRange = options.classRange ?? [1, 8];
	const attributeRange = options.attributeRange ?? [10, 55];
	const idRange = options.idRange ?? [5, 15];
	const mark = options.mark ?? true;
	const doc = documentFor(root);
	const selector = mark ? `*:not([${GUARD_ATTRIBUTE}])` : '*';
	let processed = 0;

	for (const element of Array.from(root.querySelectorAll(selector))) {
		if (matchesExcluded(element, exclude)) continue;
		const parent = element.parentNode;
		if (parent) {
			for (let count = randomInt(random, ...commentRange); count > 0; count--) {
				let comment = '';
				for (let line = randomInt(random, 10, 20); line > 0; line--) {
					comment += `${randomString(random, 1, 5)}\n`;
				}
				parent.insertBefore(doc.createComment(comment), element);
			}
		}
		if (!element.hasAttribute('id')) {
			element.id = randomString(random, ...idRange);
		}
		for (let count = randomInt(random, ...classRange); count > 0; count--) {
			element.classList.add(randomString(random, 6, 20));
		}
		for (let count = randomInt(random, ...attributeRange); count > 0; count--) {
			element.setAttribute(
				randomString(random, 6, 12),
				random() > 0.5 ? randomString(random, 1, 5) : ''
			);
		}
		if (mark) element.setAttribute(GUARD_ATTRIBUTE, '');
		processed++;
	}

	// Protected attributes: `_src` becomes a real `src` (ads excluded).
	for (const element of Array.from(root.querySelectorAll('*'))) {
		if (matchesExcluded(element, exclude)) continue;
		for (const attribute of Array.from(element.attributes)) {
			if (!attribute.name.startsWith('_')) continue;
			try {
				element.setAttribute(attribute.name.slice(1), attribute.value);
				element.removeAttribute(attribute.name);
			} catch {
				// Invalid attribute names are left alone.
			}
		}
	}
	return processed;
}

const INTERACTIVE_SELECTOR = [
	'sf-ad-unit',
	'[draggable="true"]',
	'input',
	'textarea',
	'select',
	'[contenteditable]:not([contenteditable="false"])',
	'[data-address]',
	'[data-newtab-address]',
	'[data-ai-source]',
	'[data-connection-source]',
	'[data-library]',
	'[data-toolkit]',
	'[data-devtools]',
	'[data-command-palette]',
	'[data-bookmark-pop]',
	'[data-site-info]',
	'[data-media-sessions]',
	'[data-shortcuts-pop]',
	'[data-tab-search]',
	'dialog',
	'[role="dialog"]',
	'[role="alertdialog"]'
].join(',');

/** True for controls whose native menus, selection or dragging must work. */
export function isInteractiveTarget(target: EventTarget | null): boolean {
	const element = target as Element | null;
	if (!element || typeof element.closest !== 'function') return false;
	try {
		return element.closest(INTERACTIVE_SELECTOR) !== null;
	} catch {
		return false;
	}
}

export interface ProtectionOptions {
	/** Document to bind to. */
	target?: Document;
	/** Return true to leave this event alone. */
	allow?: (target: EventTarget | null) => boolean;
}

function bind(
	type: string,
	handler: (event: Event) => void,
	options: ProtectionOptions
): () => void {
	const target = options.target ?? document;
	target.addEventListener(type, handler);
	return () => target.removeEventListener(type, handler);
}

export function blockContextMenu(options: ProtectionOptions = {}): () => void {
	const allow = options.allow ?? isInteractiveTarget;
	return bind(
		'contextmenu',
		event => {
			if (allow(event.target)) return;
			event.preventDefault();
		},
		options
	);
}

export function blockDrag(options: ProtectionOptions = {}): () => void {
	const allow = options.allow ?? isInteractiveTarget;
	return bind(
		'dragstart',
		event => {
			if (allow(event.target)) return;
			event.preventDefault();
		},
		options
	);
}

export function blockSelection(options: ProtectionOptions = {}): () => void {
	const allow = options.allow ?? isInteractiveTarget;
	return bind(
		'selectstart',
		event => {
			if (allow(event.target)) return;
			event.preventDefault();
		},
		options
	);
}

const CONSOLE_METHODS = [
	'log',
	'debug',
	'warn',
	'error',
	'dir',
	'dirxml',
	'assert',
	'table'
] as const;

/** Silences console output. Returns a restore function. */
export function blockConsoleOutput(target: Console = console): () => void {
	const saved = new Map<string, unknown>();
	const record = target as unknown as Record<string, unknown>;
	for (const method of CONSOLE_METHODS) {
		saved.set(method, record[method]);
		try {
			record[method] = () => null;
		} catch {
			// Frozen consoles keep their method.
		}
	}
	return () => {
		for (const [method, value] of saved) {
			try {
				record[method] = value;
			} catch {}
		}
	};
}

/**
 * Blocks the usual source-viewing shortcuts (F12, Ctrl/Cmd+Shift+I/J/C,
 * Ctrl/Cmd+U) without stopping the app's own key handlers: it only cancels
 * the browser default action.
 */
export function blockShortcuts(options: ProtectionOptions = {}): () => void {
	const handler = (event: Event) => {
		const key = event as KeyboardEvent;
		const letter = String(key.key ?? '').toUpperCase();
		const modifier = key.ctrlKey || key.metaKey;
		const blocked =
			letter === 'F12' ||
			(modifier && key.shiftKey && (letter === 'I' || letter === 'J' || letter === 'C')) ||
			(modifier && !key.shiftKey && letter === 'U');
		if (blocked) event.preventDefault();
	};
	return bind('keydown', handler, options);
}

export interface AntiDevToolsOptions {
	intervalMs?: number;
	thresholdMs?: number;
	/** Consecutive slow probes required before acting. */
	strikes?: number;
	/** Injectable probe returning elapsed milliseconds. */
	probe?: () => number;
	onDetected?: () => void;
}

const RELOAD_KEY = 'html-guard-reload-at';

/** Reloads at most once every five seconds so detection cannot loop. */
export function reloadOnce(now = Date.now()): boolean {
	try {
		const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
		if (last && now - last < 5000) return false;
		sessionStorage.setItem(RELOAD_KEY, String(now));
	} catch {}
	location.reload();
	return true;
}

/**
 * Watches for an attached debugger by timing a `debugger` statement. When the
 * probe is consistently slow (DevTools pauses on it), `onDetected` runs once.
 * Returns a stop function.
 */
export function antiDevTools(options: AntiDevToolsOptions = {}): () => void {
	const intervalMs = options.intervalMs ?? 1000;
	const thresholdMs = options.thresholdMs ?? 120;
	const strikes = options.strikes ?? 2;
	const onDetected = options.onDetected ?? (() => void reloadOnce());
	const probe =
		options.probe ??
		(() => {
			const started = Date.now();
			// Indirect eval keeps the statement out of this function's scope.
			(0, eval)('debugger');
			return Date.now() - started;
		});
	let hits = 0;
	const timer = setInterval(() => {
		try {
			if (probe() <= thresholdMs) {
				hits = 0;
				return;
			}
			if (++hits < strikes) return;
			clearInterval(timer);
			onDetected();
		} catch {
			// A failed probe is never proof of DevTools.
		}
	}, intervalMs);
	return () => clearInterval(timer);
}

export const loader = {
	loadStyleByRef(stylePath: string, target: Document = document): void {
		const link = target.createElement('link');
		link.rel = 'stylesheet';
		link.href = stylePath;
		target.head.appendChild(link);
	},
	loadScriptBySrc(scriptPath: string, target: Document = document): void {
		const script = target.createElement('script');
		script.src = scriptPath;
		target.head.appendChild(script);
	},
	loadScriptBySrc_ContentLoaded(scriptPath: string, target: Document = document): void {
		if (target.readyState === 'loading') {
			target.addEventListener('DOMContentLoaded', () => loader.loadScriptBySrc(scriptPath, target), { once: true });
			return;
		}
		loader.loadScriptBySrc(scriptPath, target);
	}
};

export interface HtmlGuardOptions {
	obfuscate?: boolean;
	obfuscationIntervalMs?: number;
	contextMenu?: boolean;
	drag?: boolean;
	selection?: boolean;
	shortcuts?: boolean;
	antiDevTools?: boolean;
	consoleOutput?: boolean;
	root?: ParentNode;
}

let installedCleanup: (() => void) | null = null;

/**
 * Installs the protection profile once per document. Ads are excluded from
 * obfuscation and protections keep editable controls usable. Returns a
 * cleanup function.
 */
export function installHtmlGuard(options: HtmlGuardOptions = {}): () => void {
	if (installedCleanup) return installedCleanup;
	const root = options.root ?? document;
	const cleanups: Array<() => void> = [];
	if (options.obfuscate ?? true) {
		const pass = () => {
			try {
				obfuscatePageSource(root);
			} catch {
				// A DOM mid-mutation must not break the page.
			}
		};
		pass();
		const timer = setInterval(pass, options.obfuscationIntervalMs ?? 2000);
		cleanups.push(() => clearInterval(timer));
	}
	if (options.contextMenu ?? true) cleanups.push(blockContextMenu());
	if (options.drag ?? true) cleanups.push(blockDrag());
	if (options.selection ?? true) cleanups.push(blockSelection());
	if (options.shortcuts ?? true) cleanups.push(blockShortcuts());
	if (options.antiDevTools ?? true) cleanups.push(antiDevTools());
	if (options.consoleOutput ?? false) cleanups.push(blockConsoleOutput());
	const cleanup = () => {
		for (const stop of cleanups) stop();
		installedCleanup = null;
	};
	installedCleanup = cleanup;
	return cleanup;
}
