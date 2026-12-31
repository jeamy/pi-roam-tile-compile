// Made-up pictures for the made-up editor: a night of coloured squares, written as a JPEG whose blocks are of one colour
// each. Nothing of it is a photograph.

export type Colour = readonly [r: number, g: number, b: number];
/** Squares of eight pixels. */
export type Squares = { readonly wide: number; readonly high: number; readonly at: (x: number, y: number) => Colour };

/** An invented field: a gradient, some stars and a faint cloud. */
export const FIELD: Squares = {
	wide: 80,
	high: 50,
	at: (x, y) => {
		const star = (x * 7919 + y * 104729) % 97 === 0 ? 0.75 : 0;
		const cloud = 0.35 * Math.exp(-((x - 48) ** 2 / 160 + (y - 22) ** 2 / 50));
		const sky = 0.08 + 0.06 * (y / 50);
		return [sky + star + cloud, sky + star + cloud * 0.55, sky * 1.4 + star + cloud * 0.8];
	},
};

// The standard's Huffman tables for the first coefficient, and the one code used of the others: nothing follows.
const LENGTHS = [
	[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
	[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0],
] as const;
const codesOf = (lengths: readonly number[]) => {
	const codes: (readonly [code: number, length: number])[] = [];
	let code = 0;
	lengths.forEach((count, at) => {
		for (let n = 0; n < count; n += 1) codes.push([code++, at + 1]);
		code <<= 1;
	});
	return codes;
};

export function jpegOf({ wide, high, at }: Squares): Buffer {
	const bytes: number[] = [];
	const word = (n: number) => bytes.push(n >> 8, n & 255);
	const part = (marker: number, body: readonly number[]) => {
		bytes.push(255, marker);
		word(body.length + 2);
		for (const byte of body) bytes.push(byte);
	};
	const [w, h] = [wide * 8, high * 8];
	bytes.push(255, 0xd8);
	part(0xdb, [0, ...new Array<number>(64).fill(8)]);
	part(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
	const symbols = Array.from({ length: 12 }, (_, n) => n);
	part(0xc4, [0x00, ...LENGTHS[0], ...symbols]);
	part(0xc4, [0x01, ...LENGTHS[1], ...symbols]);
	// One code of one bit: the end of the block.
	for (const table of [0x10, 0x11]) part(0xc4, [table, 1, ...new Array<number>(15).fill(0), 0]);
	part(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
	let [held, count] = [0, 0];
	const put = (value: number, length: number) => {
		for (let bit = length - 1; bit >= 0; bit -= 1) {
			held = (held << 1) | ((value >> bit) & 1);
			count += 1;
			if (count < 8) continue;
			bytes.push(held);
			if (held === 255) bytes.push(0);
			[held, count] = [0, 0];
		}
	};
	const codes = LENGTHS.map(codesOf);
	const last = [0, 0, 0];
	for (let y = 0; y < high; y += 1) {
		for (let x = 0; x < wide; x += 1) {
			const [r, g, b] = at(x, y).map((v) => Math.max(0, Math.min(1, v)) * 255) as unknown as Colour;
			const parts = [
				0.299 * r + 0.587 * g + 0.114 * b - 128,
				-0.1687 * r - 0.3313 * g + 0.5 * b,
				0.5 * r - 0.4187 * g - 0.0813 * b,
			];
			parts.forEach((value, n) => {
				const now = Math.round(value);
				const by = now - last[n]!;
				last[n] = now;
				const size = by === 0 ? 0 : Math.floor(Math.log2(Math.abs(by))) + 1;
				const [code, length] = codes[n === 0 ? 0 : 1]![size]!;
				put(code, length);
				put(by < 0 ? by + 2 ** size - 1 : by, size);
				put(0, 1);
			});
		}
	}
	while (count > 0) put(1, 1);
	bytes.push(255, 0xd9);
	return Buffer.from(bytes);
}
