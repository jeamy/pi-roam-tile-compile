// What needs no server: the canvas's geometry, the condensed courses, the config's differences, and the texts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { configChanges } from "../backend/config-changes.ts";
import { seriesOf } from "../backend/measures.ts";
import type { Layout } from "../contract.ts";
import { partOf, secondsOf } from "../durations.ts";
import { arranged, grown, isUntouched } from "../grid/arranged.ts";
import {
	type Box,
	fit,
	isFar,
	START_LAYOUT,
	startOn,
	TILE_NAMES,
	TILE_ROOM,
	TILE_WIDTH,
	tidied,
	wire,
	zoomed,
} from "../grid/geometry.ts";
import { messages } from "../messages.ts";
import { TableRoute } from "../table-route.ts";

const box = (x: number, y: number): Box => ({ x, y, width: 400, height: 300 });

describe("the canvas", () => {
	it("fits every tile into the stage, never larger than life", () => {
		const boxes = [box(-500, 0), box(900, 700)];
		const { x, y, zoom } = fit(boxes, { width: 1000, height: 600 });
		for (const one of boxes) {
			assert.ok(one.x * zoom + x >= 0 && (one.x + one.width) * zoom + x <= 1000);
			assert.ok(one.y * zoom + y >= 0 && (one.y + one.height) * zoom + y <= 600);
		}
		assert.equal(fit([box(0, 0)], { width: 4000, height: 4000 }).zoom, 1);
	});

	it("shows content or not without flickering at the border between", () => {
		// Fingers never rest quite: a zoom that trembles around the border changes the tiles once.
		let [far, changes] = [false, 0];
		for (const zoom of [0.62, 0.598, 0.603, 0.597, 0.61, 0.599, 0.64]) {
			const now = isFar(zoom, "phone", far);
			if (now !== far) changes += 1;
			far = now;
		}
		assert.deepEqual([far, changes], [true, 1]);
		assert.equal(isFar(0.7, "phone", far), false);
	});

	it("starts a phone, a tablet and a phone held sideways with all tiles in sight, none over another", () => {
		const stages = { phone: [360, 560], sideways: [780, 270], tablet: [740, 900] } as const;
		for (const device of ["phone", "sideways", "tablet"] as const) {
			const layout = startOn(device);
			const boxes = TILE_NAMES.map((name) => ({
				...layout[name],
				width: TILE_WIDTH[name],
				height: TILE_ROOM[name],
			}));
			for (const [n, a] of boxes.entries()) {
				for (const b of boxes.slice(n + 1)) {
					const isApart =
						a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
					assert.ok(isApart, device);
				}
			}
			const [width, height] = stages[device];
			const { x, y, zoom } = fit(boxes, { width, height }, device);
			for (const one of boxes) {
				assert.ok(one.x * zoom + x >= 0 && (one.x + one.width) * zoom + x <= width, device);
				assert.ok(one.y * zoom + y >= 0 && (one.y + one.height) * zoom + y <= height, device);
				assert.ok(one.width * zoom >= 44 && one.height * zoom >= 44, `${device}: a finger hits it`);
			}
		}
	});

	it("leads a wire around a tile that stands between its two", () => {
		const column = [box(0, 0), box(0, 400), box(0, 800)] as const;
		const around = wire(column[0], column[2], column);
		assert.ok(around.label.x < 0);
		assert.equal(wire(column[0], column[2]).label.x, 200);
		assert.deepEqual(wire(column[0], column[1], column), wire(column[0], column[1]));
	});

	it("puts untouched tiles in columns that show all of them as large as the page allows", () => {
		const sizes = [
			[1280, 750],
			[1680, 890],
			[1920, 1030],
			[2560, 1030],
			[1180, 770],
		] as const;
		for (const [width, height] of sizes) {
			const size = { width, height };
			const { layout, columns } = arranged(START_LAYOUT, {}, size, "desktop");
			const boxesOf = (all: Layout) =>
				TILE_NAMES.map((name): Box => {
					const high = all[name].folded ? 90 : TILE_ROOM[name];
					return { x: all[name].x, y: all[name].y, width: TILE_WIDTH[name], height: high };
				});
			const boxes = boxesOf(layout);
			const { zoom } = fit(boxes, size);
			assert.ok(zoom > fit(boxesOf(tidied(START_LAYOUT)), size).zoom * 1.03, `${width}: ${zoom}`);
			assert.deepEqual(columns.flat().toSorted(), TILE_NAMES.toSorted());
			for (const [n, a] of boxes.entries())
				for (const b of boxes.slice(n + 1))
					assert.ok(
						a.x + a.width + 40 <= b.x ||
							b.x + b.width + 40 <= a.x ||
							a.y + a.height + 40 <= b.y ||
							b.y + b.height + 40 <= a.y,
					);
		}
	});

	it("keeps the columns while a tile fills up a little, and has more of them on a wider page", () => {
		const size = { width: 1680, height: 890 };
		const { columns } = arranged(START_LAYOUT, {}, size, "desktop");
		assert.equal(arranged(START_LAYOUT, { monitor: 660, runs: 560 }, size, "desktop", columns).columns, columns);
		const wide = arranged(START_LAYOUT, {}, { width: 2560, height: 890 }, "desktop", columns);
		assert.ok(wide.columns.length > columns.length);
	});

	it("pushes down what a tile that grew would cover, in its column alone, while somebody works there", () => {
		const now = arranged(START_LAYOUT, {}, { width: 1680, height: 890 }, "desktop");
		const column = now.columns.find((one) => one.length > 1)!;
		const [first, second] = [column[0]!, column[1]!];
		const height = now.layout[second].y + 100;
		const next = grown(now, { [first]: height });
		assert.ok(next.layout[second].y >= now.layout[first].y + height + 40);
		for (const name of TILE_NAMES.filter((one) => !column.slice(1).includes(one)))
			assert.deepEqual(next.layout[name], now.layout[name]);
		assert.equal(grown(next, {}), next, "none moves up again");
	});

	it("knows whether somebody arranged the tiles: a folded one alone isn't it", () => {
		const { runs } = START_LAYOUT;
		assert.ok(isUntouched({ ...START_LAYOUT, runs: { ...runs, folded: true } }, "desktop"));
		assert.ok(!isUntouched({ ...START_LAYOUT, runs: { ...runs, x: runs.x + 10 } }, "desktop"));
		assert.ok(isUntouched(null, "tablet") && !isUntouched(startOn("tablet"), "tablet"));
	});

	it("zooms around the point given, within its bounds", () => {
		const camera = { x: 40, y: -20, zoom: 0.5 };
		const next = zoomed(camera, 1, 300, 200);
		assert.equal((300 - camera.x) / camera.zoom, (300 - next.x) / next.zoom);
		assert.equal(zoomed(camera, 99, 0, 0).zoom, 2);
		assert.equal(zoomed(camera, 0, 0, 0).zoom, 0.2);
	});

	it("joins tiles side by side at their sides, and in a column at foot and top", () => {
		assert.equal(wire(box(0, 0), box(800, 0)).ends.length, 0);
		assert.deepEqual(wire(box(0, 0), box(20, 500)).ends, [
			{ x: 200, y: 300 },
			{ x: 220, y: 500 },
		]);
	});

	it("keeps the wire up a column beside the one down it", () => {
		assert.deepEqual(wire(box(20, 500), box(0, 0)).ends, [
			{ x: 320, y: 500 },
			{ x: 300, y: 300 },
		]);
	});

	it("joins a tile with one on its left from side to side, not around both", () => {
		const { ends, path } = wire(box(800, 0), box(0, 100));
		assert.deepEqual(ends, [
			{ x: 800, y: 54 },
			{ x: 400, y: 154 },
		]);
		assert.equal(path, "M800 54C600 54 600 154 400 154");
	});
});

describe("a course over the frames", () => {
	it("keeps a gap where nothing was measured, and is none when nothing was at all", () => {
		assert.deepEqual(seriesOf([1, null, 3]), { frames: 3, points: [1, null, 3], lost: [] });
		assert.equal(seriesOf([null, null]), null);
		assert.equal(seriesOf([]), null);
	});

	it("condenses many frames to medians that leave out what is missing", () => {
		const series = seriesOf(Array.from({ length: 1300 }, (_, at) => (at % 10 === 0 ? null : 5)));
		assert.equal(series?.points.length, 130);
		assert.ok(series.points.every((point) => point === 5));
	});
});

describe("two configs", () => {
	it("differ value by value, a missing one as none", () => {
		assert.deepEqual(configChanges("a:\n  b: 1\n  c: [1, 2]\n", "a:\n  b: 1.0\n  c: [1, 3]\nd: x\n"), [
			{ key: "a.c", before: "[1,2]", after: "[1,3]" },
			{ key: "d", before: null, after: '"x"' },
		]);
	});

	it("aren't compared when one is no config", () => {
		assert.equal(configChanges("a: 1", "just words"), undefined);
		assert.equal(configChanges("a: [", "a: 1"), undefined);
	});
});

it("adds up the phases that ran, and nothing when one of them has no duration", () => {
	const phase = (status: string, seconds: number | null) => ({ name: "P", status, progress: 1, seconds });
	assert.equal(secondsOf([phase("ok", 3), phase("skipped", null), phase("pending", null)]), 3);
	assert.equal(secondsOf([phase("ok", 3), phase("running", null)]), null);
	assert.equal(secondsOf([]), null);
});

it("adds up what a stopped run's phases took as far as they tell, with how many of those begun that is", () => {
	const phase = (status: string, seconds: number | null) => ({ name: "P", status, progress: 1, seconds });
	const stopped = [
		phase("ok", 3),
		phase("skipped", null),
		phase("ok", 4),
		phase("aborted", null),
		phase("pending", null),
	];
	assert.deepEqual(partOf(stopped), { seconds: 7, timed: 2, begun: 3 });
	assert.equal(partOf([phase("aborted", null), phase("pending", null)]), null, "no duration at all is no 0");
	assert.equal(partOf([]), null);
});

it("reads a tile's piece of the address and no other", () => {
	assert.equal(TableRoute.parse([])?.value, "table");
	assert.equal(TableRoute.parse(["monitor"])?.value, "monitor");
	assert.equal(TableRoute.parse(["monitor", "x"]), undefined);
	assert.equal(TableRoute.parse(["elsewhere"]), undefined);
});

describe("the texts", () => {
	/** The text `key` in `locale` with `values`. */
	const text = (locale: string, key: string, ...values: unknown[]) => {
		const found: unknown = messages.translations.find((one) => one.locale === locale)?.messages[key];
		return typeof found === "function" ? found(...values) : found;
	};

	it("names which of its two limits holds for blurred frames", () => {
		assert.equal(
			text("de", "checkBlurredHow", "1,5", "5,37", undefined),
			"1,5 × Median der verwendeten Frames, 5,37 px.",
		);
		assert.equal(
			text("de", "checkBlurredHow", "1,5", "10", "13,55"),
			"Messgrenze der FWHM, 13,55 px: 1,5 × Median der verwendeten Frames, 10 px, läge darüber.",
		);
		assert.equal(
			text("en", "checkBlurredHow", "1.5", "10", "13.55"),
			"Ceiling of the FWHM measurement, 13.55 px: 1.5 × the median of the used frames, 10 px, would be above it.",
		);
	});

	it("says how many of the phases begun a sum holds", () => {
		assert.equal(text("de", "phasesPart", "21:38 min", 7, 8), "21:38 min (7 von 8 begonnenen Phasen)");
		assert.equal(text("en", "phasesPart", "21:38 min", 7, 8), "21:38 min (7 of 8 phases begun)");
	});

	it("words a suggestion as one, with its quantity and bound", () => {
		assert.equal(text("en", "suggestFew", "40", 50), "Suggestion: situation “Few frames”. Frames: 40 (< 50).");
		assert.equal(text("de", "suggestFew", "40", 50), "Vorschlag: Situation „Wenige Frames“. Frames: 40 (< 50).");
		assert.equal(text("de", "wireMeasuresWhy"), "Wird aktualisiert, sobald eine Phase ihre Datei geschrieben hat.");
	});
});
