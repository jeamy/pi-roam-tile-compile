import assert from "node:assert/strict";
import { it } from "node:test";
import { base64url, fromBase64, joined, utf8Length } from "../bytes.ts";

it("bytes are as Node has them", () => {
	for (const text of ["", "a", "ab", "abc", "M 31/ä€😀?>", "\u00ff".repeat(5)]) {
		const bytes = Buffer.from(text, "utf8");
		assert.equal(base64url(text), bytes.toString("base64url"));
		assert.equal(utf8Length(text), bytes.byteLength);
		assert.deepEqual([...fromBase64(bytes.toString("base64"))!], [...bytes]);
		assert.deepEqual([...joined([bytes.subarray(0, 2), new Uint8Array(), bytes.subarray(2)])], [...bytes]);
	}
	assert.equal(fromBase64("no base64!"), undefined);
});
