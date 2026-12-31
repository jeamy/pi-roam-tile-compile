// What goes on here is told from what has to be looked for.
import assert from "node:assert/strict";
import { it } from "node:test";
import { during } from "../see-through.ts";

it("has a result looked for that could not be noted: its mark goes first, whatever happened", async () => {
	const marks = new Set<string>();
	const seen: boolean[] = [];
	const look = () => void seen.push(marks.has("a"));
	const failing = during(marks, "a", () => Promise.reject(new Error("not noted")), look);
	assert.ok(marks.has("a"));
	await assert.rejects(failing, /not noted/);
	assert.equal(await during(marks, "a", () => Promise.resolve(1), look), 1);
	assert.deepEqual([seen, marks.size], [[false, false], 0]);
});
