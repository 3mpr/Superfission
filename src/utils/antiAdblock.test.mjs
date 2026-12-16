import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const {
	adFrameCollapsed,
	adUnitsBlocked,
	continuePrompt,
	CONTINUE_PROMPTS,
	createAdblockGate,
	gateMarkup,
	hostVisible
} = await import('./antiAdblock.ts').catch(() => ({}));

function fixture() {
	const { window } = new JSDOM(
		'<div class="root"><sf-ad-unit><iframe></iframe></sf-ad-unit></div>'
	);
	const unit = window.document.querySelector('sf-ad-unit');
	const frame = unit.querySelector('iframe');
	const box = (width, height) => ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 });
	const expose = (element, boxes) => {
		element.getClientRects = () => boxes;
		element.getBoundingClientRect = () => boxes[0] ?? box(0, 0);
	};
	return {
		window,
		unit,
		frame,
		showUnit: () => expose(unit, [box(320, 160)]),
		hideUnit: () => expose(unit, []),
		sizeFrame: (width, height) => expose(frame, height > 0 ? [box(width, height)] : [])
	};
}

test('adFrameCollapsed reports frames with no box after cosmetic filtering', () => {
	const { frame, sizeFrame } = fixture();
	sizeFrame(300, 160);
	assert.equal(adFrameCollapsed(frame), false);
	sizeFrame(0, 0);
	assert.equal(adFrameCollapsed(frame), true);
});

test('adUnitsBlocked ignores units hidden by our own responsive layout', () => {
	const { unit, frame, showUnit, hideUnit, sizeFrame } = fixture();
	showUnit();
	sizeFrame(300, 160);
	assert.equal(adUnitsBlocked(unit.parentElement), false);

	// A narrow viewport hides the flanking unit: that is layout, not blocking.
	hideUnit();
	sizeFrame(0, 0);
	assert.equal(adUnitsBlocked(unit.parentElement), false);
});

test('adUnitsBlocked reports visible units whose frame was collapsed', () => {
	const { unit, showUnit, sizeFrame } = fixture();
	showUnit();
	sizeFrame(0, 0);
	assert.equal(adUnitsBlocked(unit.parentElement), true);
});

test('no ad units means no detection', () => {
	const { window } = new JSDOM('<div class="root"></div>');
	assert.equal(adUnitsBlocked(window.document.querySelector('.root')), false);
});

test('continuing without ads takes three deliberate clicks', () => {
	assert.equal(CONTINUE_PROMPTS.length, 3);
	const clicks = [];
	let stage = 0;
	for (;;) {
		const prompt = continuePrompt(stage);
		clicks.push(prompt.label);
		stage = prompt.next;
		if (prompt.done) break;
	}
	assert.deepEqual(clicks, [...CONTINUE_PROMPTS]);
	assert.equal(clicks.length, 3, 'three prompts, then the bypass');
});

test('the gate lives in a closed shadow root on a random, hook-free host', () => {
	const { window } = new JSDOM('<html><body><sf-ad-unit><iframe></iframe></sf-ad-unit></body></html>');
	const gate = createAdblockGate(window.document, 'open');
	try {
		assert.match(gate.host.localName, /^x-[a-z]{10}$/);
		assert.deepEqual(gate.host.getAttributeNames(), ['style'], 'no id, class or data hooks');
		assert.equal(gate.host.parentElement, window.document.documentElement);
		assert.ok(gate.root.querySelector('[data-adblock-retry]'));
		assert.ok(gate.root.querySelector('[data-adblock-continue]'));
		assert.equal(gate.root.querySelector('[role="alertdialog"]').getAttribute('aria-modal'), 'true');
		// The static page markup never contains the gate.
		assert.equal(window.document.querySelector('[data-adblock-notice]'), null);
	} finally {
		gate.destroy();
	}
	assert.equal(window.document.querySelector(gate.host.localName), null);
});

test('a hidden or disconnected gate is reported as not visible', () => {
	const { window } = new JSDOM('<body></body>');
	const gate = createAdblockGate(window.document, 'open');
	const box = { width: 320, height: 200, top: 0, left: 0, right: 320, bottom: 200, x: 0, y: 0 };
	gate.host.getBoundingClientRect = () => box;
	assert.equal(hostVisible(gate.host), true);
	gate.host.style.display = 'none';
	assert.equal(hostVisible(gate.host), false);
	gate.host.style.display = 'block';
	gate.host.style.visibility = 'hidden';
	assert.equal(hostVisible(gate.host), false);
	gate.host.style.visibility = 'visible';
	gate.destroy();
	assert.equal(hostVisible(gate.host), false);
});

test('gate markup carries the retry, progressive continue and status controls', () => {
	const markup = gateMarkup();
	assert.match(markup, /data-adblock-retry/);
	assert.match(markup, /data-adblock-continue/);
	assert.match(markup, /data-adblock-status/);
	assert.match(markup, /role="alertdialog"/);
	assert.match(markup, /aria-modal="true"/);
});

test('continue stages clamp instead of looping or crashing', () => {
	assert.deepEqual(continuePrompt(-4), { label: CONTINUE_PROMPTS[0], next: 1, done: false });
	assert.deepEqual(continuePrompt(1.9), { label: CONTINUE_PROMPTS[1], next: 2, done: false });
	assert.deepEqual(continuePrompt(2), { label: CONTINUE_PROMPTS[2], next: 3, done: true });
	assert.equal(continuePrompt(3).done, true);
	assert.equal(continuePrompt(99).done, true);
});
