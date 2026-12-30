// The one way a draft leaves the table. Before each save the file is read again, the draft checked by the backend, and
// the save names the text it was made from, so nobody's change is written over. A save whose answer didn't come is never
// sent again: the file says whether it was carried out.

import { type Check, checkConfig, hashOf, writeConfig } from "./backend/config.ts";
import { BackendFailure, problemOf } from "./backend/failure.ts";
import { type Basis, basisOf, draftChanges, draftText, foreignChanges, type StoredDraft } from "./config/draft.ts";
import { readValue, typedOf } from "./config/values.ts";
import type { ConfigWatch } from "./config-watch.ts";
import type { Review, Saved } from "./contract.ts";

const NOTHING_FOUND = { errors: [], warnings: [], pathIssues: [] };

type Ready = { readonly review: Review; readonly yaml: string; readonly basis: Basis };

/** Looks at `draft` as a save would: `yaml` is what it would write. */
async function look(
	address: string,
	watch: ConfigWatch,
	draft: () => StoredDraft,
	signal: AbortSignal,
): Promise<Ready | { readonly review: Review }> {
	let answer: Omit<Review, "kind" | "problem"> = { rev: draft().rev, changes: [], ...NOTHING_FOUND };
	try {
		const { params, current } = await watch.refresh(signal);
		const now = draft();
		const basis = basisOf(now, current);
		answer = { ...answer, rev: now.rev, changes: draftChanges(now, basis, params) };
		const end = (kind: Review["kind"], found: Partial<Check> = {}) => ({
			review: { ...answer, ...found, kind, problem: "none" as const },
		});
		if (foreignChanges(now, current).length > 0) return end("foreign");
		if (answer.changes.length === 0) return end("nothing");
		// The parameters may have changed since a value was typed.
		const errors = Object.entries(now.edits).flatMap(([path, { json }]) => {
			const param = params.get(path);
			return param !== undefined && readValue(param, typedOf(json)).ok ? [] : [`${path}: ${json}`];
		});
		if (errors.length > 0) return end("invalid", { errors });
		const yaml = draftText(now, basis);
		if (yaml === undefined) return end("unwritable");
		const { ok, ...found } = await checkConfig(address, yaml, signal);
		const review: Review = { ...answer, ...found, kind: ok ? "ready" : "invalid", problem: "none" };
		return { review, yaml, basis };
	} catch (error) {
		return { review: { ...answer, kind: "failed", problem: problemOf(error) } };
	}
}

export const reviewDraft = async (...args: Parameters<typeof look>): Promise<Review> => (await look(...args)).review;

/** Saves the draft at `rev`. `saved` is called with what the file holds then, before this answers. */
export async function saveDraft(
	address: string,
	watch: ConfigWatch,
	draft: () => StoredDraft,
	rev: number,
	saved: (written: StoredDraft, basis: Basis) => Promise<unknown>,
	signal: AbortSignal,
): Promise<Saved> {
	const answer = (kind: Saved["kind"], problem: Saved["problem"] = "none", errors: string[] = []): Saved => ({
		kind,
		problem,
		errors,
	});
	if (draft().rev !== rev) return answer("moved");
	const written = draft();
	const ready = await look(address, watch, () => written, signal);
	const { review } = ready;
	if (review.kind === "failed") return answer("notSaved", review.problem);
	if (review.kind !== "ready" || !("yaml" in ready)) {
		return answer(review.kind === "ready" ? "notSaved" : review.kind, "none", review.errors);
	}
	const { yaml, basis } = ready;
	// Someone changed the draft while the backend checked it: what they see now isn't what was looked at.
	if (draft().rev !== rev) return answer("moved");
	const sha = hashOf(yaml);
	const done = async () => {
		await saved(written, { ...basis, sha, yaml });
		watch.retry();
		return answer("saved");
	};
	try {
		if ((await writeConfig(address, yaml, basis.sha, signal)) === sha) return await done();
	} catch (error) {
		// Only an answer that says no is a no. Anything else may have been carried out.
		const refused = error instanceof BackendFailure ? error.answer : undefined;
		if (refused !== undefined && refused.status !== 409 && refused.status < 500) {
			return answer("notSaved", "refused", [refused.words].filter(Boolean));
		}
	}
	try {
		const { current } = await watch.refresh(signal);
		if (current.sha === sha) return await done();
		return current.sha === basis.sha ? answer("notSaved", "refused") : answer("foreign");
	} catch (error) {
		return answer("unclear", problemOf(error));
	}
}
