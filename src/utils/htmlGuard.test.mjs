import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const {
	AD_EXCLUSIONS,
	GUARD_ATTRIBUTE,
	antiDevTools,
	blockConsoleOutput,
	blockContextMenu,
	blockDrag,
	blockSelection,
	blockShortcuts,
	isInteractiveTarget,
	loader,
	obfuscatePageSource,
} = await import('./htmlGuard.ts').catch(() => ({}));

function fixture(html) {
	const dom = new JSDOM(html);
	return { window: dom.window, document: dom.window.document };
}

// Deterministic LCG so junk names vary but tests stay reproducible.
function seeded(seed = 1) {
	let state = seed;
	return () => {
		state = (state * 1664525 + 1013904223) % 4294967296;
		return state / 4294967296;
	};
}

function commentsBefore(element) {
	let count = 0;
	for (let node = element.previousSibling; node; node = node.previousSibling) {
		if (node.nodeType === 8) count++;
	}
	return count;
}

test('obfuscation adds noise but keeps real ids, classes and attributes', () => {
	const { document } = fixture(
		'<body><div id="real" class="keep" data-x="1"><span>hi</span></div></body>'
	);
	const host = document.querySelector('#real');
	const processed = obfuscatePageSource(document.body, { random: seeded() });
	assert.equal(processed, 2, 'div and span are processed, the root is not');
	assert.equal(host.id, 'real');
	assert.ok(host.classList.contains('keep'));
	assert.equal(host.getAttribute('data-x'), '1');
	assert.ok(host.hasAttribute(GUARD_ATTRIBUTE));
	assert.ok(host.getAttributeNames().length > 10, 'junk attributes were added');
	assert.ok(host.classList.length > 1, 'junk classes were added');
	assert.ok(commentsBefore(host) >= 5, 'junk comments were added');
	assert.notEqual(document.querySelector('span').id, '', 'missing ids get a fake one');
});

test('a second pass only touches newly added elements', () => {
	const { document } = fixture('<body><p>one</p></body>');
	obfuscatePageSource(document.body, { random: seeded() });
	const firstPass = document.querySelector('p').getAttributeNames().length;
	assert.equal(obfuscatePageSource(document.body, { random: seeded() }), 0);
	assert.equal(document.querySelector('p').getAttributeNames().length, firstPass);
	const added = document.createElement('p');
	document.body.appendChild(added);
	assert.equal(obfuscatePageSource(document.body, { random: seeded() }), 1);
	assert.ok(added.hasAttribute(GUARD_ATTRIBUTE));
});

test('ad units and their descendants are never obfuscated', () => {
	const { document } = fixture(`
		<body>
			<sf-ad-unit data-aads-slot><div id="frame"><iframe data-aa="2465870"></iframe></div></sf-ad-unit>
			<div class="workspace-newtab-ads"><div data-ad-slot="left"></div></div>
			<p>text</p>
		</body>
	`);
	const unit = document.querySelector('sf-ad-unit');
	const frame = unit.querySelector('iframe');
	const frameAttributes = frame.getAttributeNames();
	const processed = obfuscatePageSource(document.body, { random: seeded() });
	assert.equal(processed, 1, 'only the paragraph is processed');
	assert.deepEqual(unit.getAttributeNames(), ['data-aads-slot']);
	assert.deepEqual(frame.getAttributeNames(), frameAttributes);
	assert.equal(unit.querySelector('div').id, 'frame', 'ad markup keeps its real ids');
	assert.equal(commentsBefore(unit), 0, 'no junk comments around the ad either');
	assert.ok(document.querySelector('p').hasAttribute(GUARD_ATTRIBUTE));
});

test('protected underscore attributes become real ones, except on ads', () => {
	const { document } = fixture(
		'<body><img _src="x.png" _alt="x"><sf-ad-unit><img _src="ad.png"></sf-ad-unit></body>'
	);
	obfuscatePageSource(document.body, { random: seeded() });
	const image = document.querySelector('body > img');
	assert.equal(image.getAttribute('src'), 'x.png');
	assert.equal(image.getAttribute('alt'), 'x');
	assert.equal(image.hasAttribute('_src'), false);
	assert.equal(image.hasAttribute('_alt'), false);
	const adImage = document.querySelector('sf-ad-unit img');
	assert.equal(adImage.getAttribute('_src'), 'ad.png');
	assert.equal(adImage.hasAttribute('src'), false);
});

test('interactive controls are recognised for protection exemptions', () => {
	const { document } = fixture(
		'<body><p></p><input><textarea></textarea><div data-address></div><sf-ad-unit></sf-ad-unit><div contenteditable="true"></div></body>'
	);
	assert.equal(isInteractiveTarget(document.querySelector('p')), false);
	for (const selector of ['input', 'textarea', '[data-address]', 'sf-ad-unit', '[contenteditable]']) {
		assert.equal(isInteractiveTarget(document.querySelector(selector)), true, selector);
	}
	assert.equal(isInteractiveTarget(null), false);
});

test('context menu is cancelled outside controls and kept on them', () => {
	const { window, document } = fixture('<body><p>text</p><input></body>');
	const stop = blockContextMenu({ target: document });
	const fire = selector => {
		const event = new window.Event('contextmenu', { bubbles: true, cancelable: true });
		document.querySelector(selector).dispatchEvent(event);
		return event.defaultPrevented;
	};
	assert.equal(fire('p'), true);
	assert.equal(fire('input'), false);
	stop();
	assert.equal(fire('p'), false);
});

test('drag and selection are cancelled outside draggable or editable targets', () => {
	const { window, document } = fixture(
		'<body><p>text</p><input><div draggable="true"></div></body>'
	);
	const stopDrag = blockDrag({ target: document, allow: target => isInteractiveTarget(target) || target?.getAttribute?.('draggable') === 'true' });
	const stopSelection = blockSelection({ target: document });
	const fire = (type, selector) => {
		const event = new window.Event(type, { bubbles: true, cancelable: true });
		document.querySelector(selector).dispatchEvent(event);
		return event.defaultPrevented;
	};
	assert.equal(fire('dragstart', 'p'), true);
	assert.equal(fire('dragstart', '[draggable]'), false);
	assert.equal(fire('selectstart', 'p'), true);
	assert.equal(fire('selectstart', 'input'), false);
	stopDrag();
	stopSelection();
	assert.equal(fire('dragstart', 'p'), false);
	assert.equal(fire('selectstart', 'p'), false);
});

test('console blocking silences the listed methods and restores them', () => {
	const calls = [];
	const fake = {
		log: (...args) => calls.push(['log', ...args]),
		debug: () => {},
		warn: () => {},
		error: () => {},
		dir: () => {},
		dirxml: () => {},
		assert: () => {},
		table: () => {}
	};
	const original = fake.log;
	const restore = blockConsoleOutput(fake);
	fake.log('hidden');
	assert.deepEqual(calls, []);
	restore();
	assert.equal(fake.log, original);
	fake.log('shown');
	assert.deepEqual(calls, [['log', 'shown']]);
});

test('source-view shortcuts are cancelled without stopping app handlers', () => {
	const { window, document } = fixture('<body></body>');
	const seen = [];
	document.addEventListener('keydown', event => seen.push(event.key));
	const stop = blockShortcuts({ target: document });
	const fire = init => {
		const event = new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
		document.dispatchEvent(event);
		return event.defaultPrevented;
	};
	assert.equal(fire({ key: 'F12' }), true);
	assert.equal(fire({ key: 'i', ctrlKey: true, shiftKey: true }), true);
	assert.equal(fire({ key: 'u', ctrlKey: true }), true);
	assert.equal(fire({ key: 'i', ctrlKey: true, shiftKey: true }) && seen.length > 0, true);
	assert.equal(fire({ key: 'a', ctrlKey: true }), false);
	stop();
	assert.equal(fire({ key: 'F12' }), false);
});

test('anti-devtools needs consecutive slow probes and acts once', async () => {
	let detected = 0;
	const probes = [10, 500, 10, 500, 500, 500];
	const stop = antiDevTools({
		intervalMs: 1,
		thresholdMs: 100,
		strikes: 2,
		probe: () => probes.shift() ?? 500,
		onDetected: () => detected++
	});
	await new Promise(resolve => setTimeout(resolve, 40));
	stop();
	assert.equal(detected, 1, 'one detection after two slow probes in a row');
});

test('anti-devtools ignores isolated slow probes', async () => {
	let detected = 0;
	const probes = [500, 10, 500, 10];
	const stop = antiDevTools({
		intervalMs: 1,
		thresholdMs: 100,
		strikes: 2,
		probe: () => probes.shift() ?? 10,
		onDetected: () => detected++
	});
	await new Promise(resolve => setTimeout(resolve, 40));
	stop();
	assert.equal(detected, 0);
});

test('loader appends styles and scripts to the target document', () => {
	const { document } = fixture('<head></head><body></body>');
	loader.loadStyleByRef('styles.css', document);
	loader.loadScriptBySrc('test.js', document);
	assert.equal(document.head.querySelector('link').getAttribute('rel'), 'stylesheet');
	assert.equal(document.head.querySelector('link').getAttribute('href'), 'styles.css');
	assert.equal(document.head.querySelector('script').getAttribute('src'), 'test.js');
	assert.ok(AD_EXCLUSIONS.includes('sf-ad-unit'));
});
