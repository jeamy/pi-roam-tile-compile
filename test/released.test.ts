// Work of an object that goes on for a moment after it ended: it stops, and its refusal ends no server.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { ChordError } from "@earendil-works/pi-roam/v1";
import { ConfigWatch } from "../config-watch.ts";
import { whileThere } from "../released.ts";
import { FakeBackend, finishedRun } from "./fake-backend.ts";

let backend: FakeBackend;
beforeEach(async () => {
	backend = await FakeBackend.start(finishedRun("night-1"));
});
afterEach(() => backend.down());

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("stops the watch of the config whose object ended while it read", async () => {
	const refusals: unknown[] = [];
	const note = (error: unknown) => refusals.push(error);
	process.on("unhandledRejection", note);
	try {
		let ended = false;
		let stopped = () => {};
		const isStopped = new Promise<void>((done) => {
			stopped = done;
		});
		const watch: ConfigWatch = new ConfigWatch(
			whileThere(
				() => {
					if (ended) throw new ChordError({ code: "released", reason: "ended", message: "made up: ended" });
				},
				() => {
					watch.stop();
					stopped();
				},
			),
			{ readMs: 5, retryMs: 5 },
		);
		watch.setAddress(backend.address);
		ended = true;
		// It is told of the end as it tells what it read: until then its first reads go on, however long they take.
		await isStopped;
		const asked = backend.asked.length;
		await pause(100);
		assert.deepEqual([refusals, backend.asked.length], [[], asked], "it asks no more");
	} finally {
		process.off("unhandledRejection", note);
	}
});

it("passes on every other error", () => {
	const tell = whileThere(
		() => {
			throw new Error("another");
		},
		() => {},
	);
	assert.throws(() => tell(1), /another/);
});
