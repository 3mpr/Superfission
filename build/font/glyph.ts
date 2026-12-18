// Glyph hardening for the obfuscated font.
//
// The obfuscated font hides text from anything that reads the page's source,
// because the source holds other characters. Anything that reads a picture of
// the page instead still sees ordinary letter shapes. This bends those shapes
// a little: each glyph keeps its size, weight and spacing, but its outline is
// warped by a fixed, seeded amount, so every letter looks slightly irregular
// the way a hand-drawn font does. People read it without noticing; an optical
// character recogniser has to work harder, and with `jitter` or a `tracking`
// below 1 (letters raised off the baseline or set closer together) noticeably
// harder still.
//
// The warp is deterministic: a given character always receives the same
// outline, so the generated font is byte-identical from build to build and
// cached copies stay valid.
import opentype from "opentype.js";

export interface GlyphHardening {
	/** Strength of the outline warp. 0 leaves outlines as they are. */
	readonly level: number;
	/** Per-glyph vertical offset as a fraction of the em. 0 keeps every glyph on the baseline. */
	readonly jitter: number;
	/** Fraction of the original advance width kept for each glyph. Below 1 sets letters closer together. */
	readonly tracking: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Read the hardening settings from the environment. Invalid values fall back to the defaults. */
export function parseGlyphHardening(env: Record<string, string | undefined> = process.env): GlyphHardening {
	const read = (name: string, fallback: number, min: number, max: number) => {
		const raw = env[name];
		if (raw === undefined || raw.trim() === "") return fallback;
		const value = Number(raw);
		return Number.isFinite(value) ? clamp(value, min, max) : fallback;
	};
	return {
		level: read("FONT_OCR_LEVEL", 2, 0, 6),
		jitter: read("FONT_OCR_JITTER", 0, 0, 0.25),
		tracking: read("FONT_OCR_TRACKING", 1, 0.5, 1)
	};
}

/** Deterministic PRNG (mulberry32), the same one the font builder uses for its shuffles. */
function makeRng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** A stable 32-bit hash of a short string, used to give each character its own draw of parameters. */
function hash(text: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

/**
 * Return a warped copy of a glyph outline, or the outline itself when the
 * settings leave nothing to do. Sizes are in font units.
 */
export function perturbGlyph(path: opentype.Path, hardening: GlyphHardening, seed: number, unitsPerEm: number): opentype.Path {
	const { level, jitter } = hardening;
	if (!(level > 0) && !(jitter > 0)) return path;
	const random = makeRng(seed);
	const mid = unitsPerEm * 0.27; // about half the x-height: the line the glyphs lean around
	const stretch = 1 + (random() * 2 - 1) * 0.045 * level; // vertical stretch of the whole glyph
	const lift = (random() * 2 - 1) * (22 * level + jitter * unitsPerEm); // baseline shift
	const lean = (random() * 2 - 1) * 0.03 * level; // lean to one side
	const on = 16 * level; // jitter of points on the outline
	const off = 64 * level; // jitter of curve handles
	const notch = 16 * level; // size of the nicks bent into long straight edges
	const out = new opentype.Path();
	let px = 0;
	let py = 0;
	// The settings are read in a fixed order so that a change to one of them
	// never re-draws the random numbers of another.
	const warp = (x: number, y: number, spread: number): [number, number] => {
		let nextX = x + lean * (y - mid);
		let nextY = y * stretch + lift;
		nextX += (random() * 2 - 1) * spread;
		nextY += (random() * 2 - 1) * spread;
		return [nextX, nextY];
	};
	for (const command of path.commands) {
		if (command.type === "M") {
			[px, py] = warp(command.x, command.y, on);
			out.moveTo(px, py);
		} else if (command.type === "L") {
			const [x, y] = warp(command.x, command.y, on);
			const length = Math.hypot(x - px, y - py);
			if (length > 360 && notch > 0) {
				// A long straight edge: bend its middle slightly sideways.
				const nx = ((y - py) / length) * notch;
				const ny = (-(x - px) / length) * notch;
				out.lineTo(px + (x - px) * 0.4 + nx, py + (y - py) * 0.4 + ny);
				out.lineTo(px + (x - px) * 0.72 - nx, py + (y - py) * 0.72 - ny);
			}
			out.lineTo(x, y);
			[px, py] = [x, y];
		} else if (command.type === "Q") {
			const [x1, y1] = warp(command.x1, command.y1, off);
			const [x, y] = warp(command.x, command.y, on);
			out.quadraticCurveTo(x1, y1, x, y);
			[px, py] = [x, y];
		} else if (command.type === "C") {
			const [x1, y1] = warp(command.x1, command.y1, off);
			const [x2, y2] = warp(command.x2, command.y2, off);
			const [x, y] = warp(command.x, command.y, on);
			out.bezierCurveTo(x1, y1, x2, y2, x, y);
			[px, py] = [x, y];
		} else {
			out.closePath();
		}
	}
	return out;
}

/** The seed of a character's own draw of parameters. */
export const glyphSeed = (character: string): number => (hash(`glyph:${character}`) ^ 0x5f3759df) >>> 0;
