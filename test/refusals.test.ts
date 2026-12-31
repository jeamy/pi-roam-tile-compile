// Both forms a backend refuses in are read, so a clear no is never taken for an unclear answer.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, it } from "node:test";
import { BackendFailure } from "../backend/failure.ts";
import { json, MIB } from "../backend/http.ts";
import { NOTHING_DELETED, sendOnce } from "../send-once.ts";

/** Answers with what the address says: the status, and the body. */
const server = createServer((request, response) => {
	const query = new URL(request.url!, "http://made-up").searchParams;
	response.writeHead(Number(query.get("status")), { "Content-Type": "application/json" });
	response.end(query.get("body"));
});
let address = "";
before(async () => {
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const ask = (status: number, body: object) =>
	json(
		address,
		`/x?${new URLSearchParams({ status: String(status), body: JSON.stringify(body) })}`,
		{
			...{ ms: 10_000, bytes: MIB },
		},
		AbortSignal.timeout(10_000),
		{},
	);
const answerOf = async (status: number, body: object) => {
	try {
		await ask(status, body);
	} catch (error) {
		if (error instanceof BackendFailure) return error.answer;
	}
	return undefined;
};
const nested = (code: string, message: string, details: object = {}) => ({ error: { code, message, details } });

it("reads the nested form, the flat one and words alone", async () => {
	for (const body of [
		nested("NO", "why", { reason: "job_stopping" }),
		{ error: true, code: "NO", message: "why", details: { reason: "job_stopping" } },
	]) {
		const answer = await answerOf(409, body);
		assert.deepEqual(
			[answer?.code, answer?.words, answer?.reason, answer?.details],
			["NO", "why", "job_stopping", { reason: "job_stopping" }],
		);
	}
	const alone = await answerOf(400, { error: "Invalid JSON" });
	assert.deepEqual([alone?.code, alone?.words], ["", "Invalid JSON"]);
});

it("takes each refusal of a deletion as one, in the form the backend has for it", async () => {
	for (const code of NOTHING_DELETED) {
		const sent = await sendOnce(() => ask(409, nested(code, "why")), NOTHING_DELETED);
		assert.deepEqual([sent.kind, sent.kind === "refused" && sent.words], ["refused", "why"], code);
	}
	// A deletion that broke off half-way (`runs_routes.cpp`, its last catch).
	const broken = await sendOnce(() => ask(404, nested("NOT_FOUND", "remove_all")), NOTHING_DELETED);
	assert.equal(broken.kind, "unclear");
});

it("takes an internal error of no named kind for no answer", async () => {
	assert.equal((await sendOnce(() => ask(500, nested("INTERNAL_ERROR", "what")))).kind, "unclear");
	assert.equal((await sendOnce(() => ask(500, nested("RUN_LAUNCH_FAILED", "what")))).kind, "refused");
	const busy = await sendOnce(() => ask(409, nested("RUN_ACTIVE", "busy", { reason: "job_stopping" })));
	assert.equal(busy.kind === "refused" && busy.busy, "stopping");
});
