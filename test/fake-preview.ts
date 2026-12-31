// Made-up previews for the made-up backend: pictures of one invented field, brighter or darker by the values asked for.
import { crc32, deflateSync } from "node:zlib";

const WIDE = 160;
const HIGH = 100;

type Colour = (x: number, y: number) => readonly [r: number, g: number, b: number];

/** A PNG of `WIDE` x `HIGH` pixels. */
function png(at: Colour): Buffer {
	const rows = Buffer.alloc((WIDE * 3 + 1) * HIGH);
	for (let y = 0; y < HIGH; y += 1) {
		for (let x = 0; x < WIDE; x += 1) {
			const put = (WIDE * 3 + 1) * y + 1 + x * 3;
			at(x, y).forEach((value, n) => {
				rows[put + n] = Math.round(255 * Math.min(1, Math.max(0, value)));
			});
		}
	}
	const part = (name: string, body: Buffer) => {
		const named = Buffer.concat([Buffer.from(name, "latin1"), body]);
		const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
		size.writeUInt32BE(body.length);
		sum.writeUInt32BE(crc32(named));
		return Buffer.concat([size, named, sum]);
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(WIDE, 0);
	head.writeUInt32BE(HIGH, 4);
	head.set([8, 2, 0, 0, 0], 8);
	const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const parts = [part("IHDR", head), part("IDAT", deflateSync(rows)), part("IEND", Buffer.alloc(0))];
	return Buffer.concat([signature, ...parts]);
}

const star = (x: number, y: number) => ((x * 7919 + y * 104729) % 389 === 0 ? 0.8 : 0);
const cloud = (x: number, y: number) => 0.4 * Math.exp(-((x - 96) ** 2 / 700 + (y - 44) ** 2 / 220));
const gradient = (x: number, y: number) => 0.25 * (x / WIDE) + 0.12 * (y / HIGH);

/** The background extraction's `view`; `degree` leaves more or less of the gradient. */
export function backgroundPicture(view: string, degree: number): Buffer {
	return png((x, y) => {
		const left = gradient(x, y);
		if (view === "background") return [left * 2, left * 1.7, left * 2.4];
		const sky = 0.08 + (view === "original" ? left : left / (4 * degree));
		const light = star(x, y) + cloud(x, y);
		return [sky + light, sky + light * 0.7, sky * 1.3 + light * 0.85];
	});
}
export const stretchedPicture = (target: number): Buffer =>
	png((x, y) => {
		const light = star(x, y) + 1.6 * cloud(x, y);
		return [target + light, target + light * 0.6, target * 1.2 + light * 0.9];
	});

export const BACKGROUND_MEASURES = {
	success: true,
	source: "stacked_rgb_solve.fits",
	width: WIDE,
	height: HIGH,
	failure_reason: "",
	channels: ["R", "G", "B"].map((channel, n) => ({
		...{
			channel,
			samples: 40 + n,
			fit_rms: 0.00123,
			guard_rejected: n === 2,
			guard_reason: n === 2 ? "made up" : "",
		},
		...{ flat_pre: 0.04, flat_post: 0.01, slope_pre: 0.02, slope_post: 0.001 },
	})),
	sample_points: Array.from({ length: 40 }, (_, n) => ({
		x: (n % 8) / 8 + 0.06,
		y: Math.floor(n / 8) / 5 + 0.1,
		channel: "R",
	})),
};
export const STRETCH_MEASURES = {
	...{ success: true, source: "stacked_rgb_pcc.fits", profile: "made-up", profile_source: "header", anchor: 0.0123 },
	...{ log_d: 2.5, black_clip_percent: 0.01, white_clip_percent: 0.2, params_source: "image", proxy_scale: 0.34 },
};
