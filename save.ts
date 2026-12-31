// The one way a draft leaves the table. Before each save the file is read again, the draft checked by the backend, and
// the save names the text it was made from, so nobody's change is written over. A save whose answer didn't come is never
// sent again: the file says whether it was carried out.

import { type Check, checkConfig, hashOf, readCurrent, writeConfig } from "./backend/config.ts";
import { BackendFailure, problemOf } from "./backend/failure.ts";
import { type Basis, basisOf, draftChanges, draftText, foreignChanges, type StoredDraft } from "./config/draft.ts";
import { readValue, typedOf } from "./config/values.ts";
import type { ConfigWatch } from "./config-watch.ts";
import type { Review, Saved } from "./contract.ts";
import { programChanges, programsOf } from "./programs.ts";

const NOTHING_FOUND = { errors: [], warnings: [], pathIssues: [] };

type Ready = { readonly review: Review; readonly yaml: string; readonly basis: Basis };

/** Looks at `draft` as a save would: `yaml` is what it would write. */
async function look(
	address: string,
	watch: ConfigWatch,
	draft: () => StoredDraft,
	confirmed: Readonly<Record<string, string>>,
	signal: AbortSignal,
): Promise<Ready | { readonly review: Review }> {
	let answer: Omit<Review, "kind" | "problem"> = {
		...{ rev: draft().rev, changes: [], blocked: null, programs: [] },
		...NOTHING_FOUND,
	};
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
		const changed = draftText(now, basis);
		if (!changed.ok) {
			const { path, why } = changed;
			return { review: { ...end("unwritable").review, blocked: { path, why } } };
		}
		const yaml = changed.text;
		answer = { ...answer, programs: programChanges(programsOf(yaml), programsOf(basis.yaml), confirmed) };
		// Not even checked: nothing with it leaves the table.
		if (answer.programs.some((one) => !one.confirmed)) return end("unconfirmed");
		const { ok, ...found } = await checkConfig(address, yaml, signal);
		const review: Review = { ...answer, ...found, kind: ok ? "ready" : "invalid", problem: "none" };
		return { review, yaml, basis };
	} catch (error) {
		return { review: { ...answer, kind: "failed", problem: problemOf(error) } };
	}
}

export const reviewDraft = async (...args: Parameters<typeof look>): Promise<Review> => (await look(...args)).review;

/**
 * Saves the draft at `rev`. `sending` is called with the hash of the text before it is sent, and has to have stored it:
 * by it the file is known as this table's own, whatever becomes of the answer.
 */
export async function saveDraft(props: {
	readonly address: string;
	/** Whether the table still asks `address`: the watch and the draft are of the one it asks. */
	readonly isThere: () => boolean;
	readonly watch: ConfigWatch;
	readonly draft: () => StoredDraft;
	readonly rev: number;
	/** The program values an owner let be sent (`programs.ts`). */
	readonly confirmed: Readonly<Record<string, string>>;
	readonly sending: (sha: string, edits: StoredDraft["edits"]) => Promise<unknown>;
	/** Forgets what `sending` stored: the backend said no. */
	readonly refused: (sha: string) => Promise<unknown>;
	/** Takes the save in as the file held it, when someone else has saved since. */
	readonly saved: (basis: Basis) => Promise<unknown>;
	readonly signal: AbortSignal;
}): Promise<Saved> {
	const { address, isThere, watch, draft, rev, confirmed, sending, refused, saved, signal } = props;
	const answer = (kind: Saved["kind"], problem: Saved["problem"] = "none", errors: string[] = []): Saved => ({
		kind,
		problem,
		errors,
	});
	const written = draft();
	if (written.rev !== rev || !isThere()) return answer("moved");
	const ready = await look(address, watch, draft, confirmed, signal);
	const { review } = ready;
	// Someone changed the draft since it was looked at.
	if (draft().rev !== rev || !isThere()) return answer("moved");
	if (review.kind === "failed") return answer("notSaved", review.problem);
	if (review.kind !== "ready" || !("yaml" in ready)) {
		return answer(review.kind === "ready" ? "notSaved" : review.kind, "none", review.errors);
	}
	const { yaml, basis } = ready;
	const sha = hashOf(yaml);
	await sending(sha, written.edits);
	if (!isThere()) {
		await refused(sha);
		return answer("moved");
	}
	let words: string[] = [];
	let carried = false;
	let conflict = false;
	try {
		carried = (await writeConfig(address, yaml, basis.sha, signal)) === sha;
	} catch (error) {
		// Only an answer that says no is a no. Anything else may have been carried out: the file tells.
		const said = error instanceof BackendFailure ? error.answer : undefined;
		words = [said?.words ?? ""].filter(Boolean);
		conflict = said?.status === 409;
		if (said !== undefined && !conflict && said.status < 500) {
			await refused(sha);
			return answer("notSaved", "refused", words);
		}
	}
	try {
		// Read by the watch, the file takes the save into the draft.
		const file = () => readCurrent(address, signal);
		let current = isThere() ? (await watch.refresh(signal)).current : await file();
		// Another backend's file, read as the table changed over, tells nothing of this one.
		if (!isThere()) current = await file();
		if (current.sha === sha) return answer("saved");
		if (carried) {
			if (isThere()) await saved({ ...basis, sha, yaml });
			return answer("saved");
		}
		// Only now: whoever was faster may have saved the very same text.
		if (conflict) await refused(sha);
		return current.sha === basis.sha ? answer("notSaved", "refused", words) : answer("foreign");
	} catch (error) {
		if (carried) return answer("saved");
		if (conflict) await refused(sha);
		return answer("unclear", problemOf(error));
	}
}
