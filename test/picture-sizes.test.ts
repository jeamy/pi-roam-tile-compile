// A picture is asked for in a size the page can show, and whole of a backend that knows no sizes.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BackendFailure } from "../backend/failure.ts";
import { readPicture } from "../backend/http.ts";
import { edgeFor, pictureType, sized, unsized } from "../picture-sizes.ts";
import { FakeBackend, finishedRun } from "./fake-backend.ts";

describe("a picture's size", () => {
	it("is the next stage that fills what the page shows", () => {
		assert.deepEqual(
			[edgeFor(0, 1), edgeFor(390, 1), edgeFor(390, 2.6), edgeFor(700, 2), edgeFor(3000, 2)],
			[480, 480, 1600, 1600, 2400],
		);
	});

	it("goes with its key and comes back, and is none for a key without one", () => {
		assert.deepEqual(unsized(sized("0f3a", 960)), { key: "0f3a", edge: 960 });
		assert.deepEqual(
			[unsized("0f3a"), unsized("0f3a.17")],
			[
				{ key: "0f3a", edge: 0 },
				{ key: "0f3a", edge: 0 },
			],
		);
		assert.equal(sized("", 960), "");
	});
});

describe("the backend", () => {
	let backend: FakeBackend;
	const run = finishedRun("night-1");
	beforeEach(async () => {
		backend = await FakeBackend.start(run);
	});
	afterEach(() => backend.down());
	const read = (edge?: number) =>
		readPicture(backend.address, run, "outputs/stacked_rgb_hms.fits", AbortSignal.timeout(5000), edge);

	it("is asked for the stage, and may answer with the whole picture", async () => {
		assert.equal(pictureType(await read(960)), "image/png", "one from before the stages");
		backend.hasStages = true;
		assert.equal(pictureType(await read(960)), "image/jpeg");
		assert.ok(backend.asked.at(-1)!.includes("edge=960"));
		assert.equal(pictureType(await read()), "image/png");
		assert.ok(!backend.asked.at(-1)!.includes("edge"));
	});

	it("isn't believed when it sends something else", async () => {
		backend.picture = Buffer.from("<html>");
		await assert.rejects(read(), (error) => error instanceof BackendFailure);
	});
});
