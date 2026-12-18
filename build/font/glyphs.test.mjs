import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import opentype from "opentype.js";
import { fontObfuscationPlugin } from "./index.ts";
import { parseGlyphHardening, perturbGlyph } from "./glyph.ts";
import { fontChecksumOk } from "./ttf.ts";

// node --import tsx --test build/font/glyphs.test.mjs

const SETTINGS = ["FONT_OCR_LEVEL", "FONT_OCR_JITTER", "FONT_OCR_TRACKING"];

/** Run the plugin's bundle step and return the files it emits, with the given environment. */
async function build(env = {}) {
	const saved = Object.fromEntries(SETTINGS.map((key) => [key, process.env[key]]));
	for (const key of SETTINGS) delete process.env[key];
	Object.assign(process.env, env);
	const files = new Map();
	const quiet = { log: console.log, info: console.log };
	console.log = () => {};
	console.info = () => {};
	try {
		await fontObfuscationPlugin().generateBundle.call(
			{
				emitFile(file) {
					files.set(file.fileName, Buffer.from(file.source));
					return file.fileName;
				}
			},
			{},
			{}
		);
	} finally {
		console.log = quiet.log;
		console.info = quiet.info;
		for (const key of SETTINGS) {
			if (saved[key] === undefined) delete process.env[key];
			else process.env[key] = saved[key];
		}
	}
	return files;
}

const parse = (buffer) => {
	const copy = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
	return opentype.parse(copy);
};

const box = (glyph) => glyph.path.getBoundingBox();

// Where the table directory of a font records its head table.
function headRecord(ttf) {
	for (let i = 0; i < ttf.readUInt16BE(4); i++) {
		const record = 12 + i * 16;
		if (ttf.toString("latin1", record, record + 4) === "head") return record;
	}
	throw new Error("the font has no head table");
}

test('every letter shape in the obfuscated font is bent, and the font is identical from build to build', async () => {
	const first = await build();
	const second = await build();
	assert.ok(first.get("roboto-obf.woff2").length > 1000, "the web font is emitted");
	assert.ok(first.get("roboto-obf.ttf").equals(second.get("roboto-obf.ttf")), "rebuilding gives the same bytes, so cached fonts stay valid");
	const ttf = first.get("roboto-obf.ttf");
	assert.ok(fontChecksumOk(ttf), "the font's whole-file checksum is valid");
	assert.equal(ttf.readUInt32BE(ttf.readUInt32BE(headRecord(ttf) + 8) + 20), 0, "the font carries no time of writing");

	const base = parse(await readFile(new URL("./Roboto-Regular.ttf", import.meta.url)));
	const font = parse(first.get("roboto-obf.ttf"));
	const mapping = JSON.parse(first.get("roboto-obf-mappings.json").toString());
	assert.ok(Object.keys(mapping).length >= 50);
	let bent = 0;
	for (const [encoded, shown] of Object.entries(mapping)) {
		const glyph = font.charToGlyph(encoded);
		const original = base.charToGlyph(shown);
		assert.equal(glyph.advanceWidth, original.advanceWidth, `${shown} keeps its width`);
		// The space has no outline to bend.
		if (!original.path.commands.length) continue;
		assert.notEqual(glyph.path.toPathData({ flipY: false }), original.path.toPathData({ flipY: false }), `${shown} is not the stock outline`);
		const own = box(glyph);
		const stock = box(original);
		// The warp may move an extreme of a letter by up to about a tenth of its height.
		const tolerance = font.unitsPerEm * 0.12;
		assert.ok(Math.abs(own.x1 - stock.x1) < tolerance && Math.abs(own.x2 - stock.x2) < tolerance, `${shown} keeps its width on the page`);
		assert.ok(Math.abs(own.y1 - stock.y1) < tolerance && Math.abs(own.y2 - stock.y2) < tolerance, `${shown} keeps its height and sits on the baseline`);
		bent++;
	}
	assert.equal(bent, Object.keys(mapping).length - 1, 'every mapped character except the space');
});

test('the environment can set letters closer together and off the baseline', async () => {
	const plainFiles = await build();
	const plain = parse(plainFiles.get("roboto-obf.ttf"));
	// The character the font shows for a space keeps the full width of a word gap.
	const space = JSON.parse(plainFiles.get("roboto-obf-reverse-mappings.json").toString())[" "];
	const strong = parse((await build({ FONT_OCR_LEVEL: "3", FONT_OCR_JITTER: "0.12", FONT_OCR_TRACKING: "0.7" })).get("roboto-obf.ttf"));
	let raised = 0;
	for (const glyph of plain.glyphs) {
		if (!glyph.unicode || !glyph.path.commands.length) continue;
		const character = String.fromCodePoint(glyph.unicode);
		const other = strong.charToGlyph(character);
		const kept = character === space ? 1 : 0.7;
		assert.ok(Math.abs(other.advanceWidth - Math.round(glyph.advanceWidth * kept)) <= 1, `${glyph.name} keeps ${kept * 100}% of its width`);
		const shift = (box(other).y1 + box(other).y2 - box(glyph).y1 - box(glyph).y2) / 2;
		assert.ok(Math.abs(shift) < plain.unitsPerEm * 0.2, `${glyph.name} stays near its line`);
		if (Math.abs(shift) > plain.unitsPerEm * 0.06) raised++;
	}
	assert.ok(raised > 10, `letters sit at different heights (${raised} of them)`);
});

test('settings are read from the environment and fall back when invalid', () => {
	assert.deepEqual(parseGlyphHardening({}), { level: 2, jitter: 0, tracking: 1 });
	assert.deepEqual(parseGlyphHardening({ FONT_OCR_LEVEL: "4", FONT_OCR_JITTER: "0.1", FONT_OCR_TRACKING: "0.8" }), { level: 4, jitter: 0.1, tracking: 0.8 });
	assert.deepEqual(parseGlyphHardening({ FONT_OCR_LEVEL: "strong", FONT_OCR_JITTER: "-1", FONT_OCR_TRACKING: "0" }), { level: 2, jitter: 0, tracking: 0.5 }, "text, negative and zero values never disable the font");
	assert.deepEqual(parseGlyphHardening({ FONT_OCR_LEVEL: "99", FONT_OCR_JITTER: "5", FONT_OCR_TRACKING: "9" }), { level: 6, jitter: 0.25, tracking: 1 }, "values are held within readable limits");
});

test('an outline is returned unchanged when there is nothing to do', async () => {
	const base = parse(await readFile(new URL("./Roboto-Regular.ttf", import.meta.url)));
	const glyph = base.charToGlyph("a");
	const idle = { level: 0, jitter: 0, tracking: 1 };
	assert.equal(perturbGlyph(glyph.path, idle, 1, base.unitsPerEm), glyph.path);
	const once = perturbGlyph(glyph.path, { ...idle, level: 2 }, 7, base.unitsPerEm);
	const twice = perturbGlyph(glyph.path, { ...idle, level: 2 }, 7, base.unitsPerEm);
	assert.equal(once.toPathData({ flipY: false }), twice.toPathData({ flipY: false }), "the same seed always gives the same shape");
	assert.notEqual(once.toPathData({ flipY: false }), perturbGlyph(glyph.path, { ...idle, level: 2 }, 8, base.unitsPerEm).toPathData({ flipY: false }), "a different seed gives a different shape");
});
