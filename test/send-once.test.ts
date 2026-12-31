// What counts as a no to something sent once.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BackendFailure } from "../backend/failure.ts";
import { NOTHING_DELETED, sendOnce, startOf } from "../send-once.ts";

const answered = (status: number, code = "", reason = "") =>
	sendOnce(
		() => Promise.reject(new BackendFailure("refused", "no", { status, code, words: "", reason })),
		NOTHING_DELETED,
	);

it("holds a new run by the backend, however its address is written", () => {
	const here = startOf("http://localhost:8080");
	for (const same of [
		"http://127.0.0.1:8080",
		"http://[::1]:8080/",
		"HTTP://LocalHost:8080",
		"http://localhost.:8080/",
	]) {
		assert.equal(startOf(same), here, same);
	}
	assert.equal(startOf("http://Made-Up.example:80/"), startOf("http://made-up.example"));
	for (const other of ["http://localhost:8081", "https://localhost:8080", "http://made-up.example:8080"]) {
		assert.notEqual(startOf(other), here, other);
	}
});

it("takes for a deletion only the codes that come before anything is removed", async () => {
	// What the backend answers when a deletion broke off half-way.
	assert.deepEqual(await answered(404), { kind: "unclear" });
	assert.deepEqual(await answered(500, "INTERNAL"), { kind: "unclear" });
	assert.deepEqual(await answered(409, "RUN_ACTIVE", "job_stopping"), {
		kind: "refused",
		words: "RUN_ACTIVE",
		busy: "stopping",
	});
	assert.deepEqual(await answered(409, "RAW_SOURCE_INSIDE_RUN"), { kind: "refused", words: "RAW_SOURCE_INSIDE_RUN" });
});
