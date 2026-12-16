import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const { adFrameCollapsed, adUnitsBlocked } =
	await import('./antiAdblock.ts').catch(() => ({}));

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
