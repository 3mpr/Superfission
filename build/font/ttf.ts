// Font file fix-ups.
//
// opentype.js stamps the time of writing into a font's head table, so two
// builds of the same font differ whenever a second passes between them. The
// obfuscated font has a fixed file name and is cached by browsers and CDNs,
// so its bytes should depend on its content alone.

/** Sum of the big-endian 32-bit words in a range, with a partial last word padded with zeros. */
function sumWords(buffer: Buffer, start: number, end: number): number {
	let sum = 0;
	for (let at = start; at < end; at += 4) {
		// eslint-disable-next-line no-bitwise
		sum = (sum + buffer.readUInt32BE(at)) >>> 0;
	}
	return sum;
}

/**
 * Zero the creation and modification times in the head table, then repair
 * the checksums that cover them. Returns the same buffer, edited in place.
 */
export function pinFontTimes(ttf: Buffer): Buffer {
	const tables = ttf.readUInt16BE(4);
	for (let i = 0; i < tables; i++) {
		const record = 12 + i * 16;
		if (ttf.toString("latin1", record, record + 4) !== "head") continue;
		const start = ttf.readUInt32BE(record + 8);
		const end = start + ttf.readUInt32BE(record + 12);
		// head layout: 20 bytes of version, revision, checksum adjustment,
		// magic, flags and units, then the two 64-bit times.
		ttf.fill(0, start + 20, start + 36);
		// Both checksums are taken with the adjustment field at zero.
		ttf.writeUInt32BE(0, start + 8);
		ttf.writeUInt32BE(sumWords(ttf, start, end), record + 4);
		// The adjustment makes the checksum of the whole file a fixed value.
		const adjustment = (0xb1b0afba - sumWords(ttf, 0, ttf.length)) >>> 0;
		ttf.writeUInt32BE(adjustment, start + 8);
		break;
	}
	return ttf;
}

/** True when the whole-file checksum of a font adds up to the fixed value. */
export function fontChecksumOk(ttf: Buffer): boolean {
	return sumWords(ttf, 0, ttf.length) === 0xb1b0afba;
}
