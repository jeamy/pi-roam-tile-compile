// What the live editors of this Pi do in runs' folders, so that nothing else is done to one meanwhile, and nothing is
// written into one that others work in. Kept in memory alone: a session is ended or found again after a restart.

import { editorPicks } from "../backend/picture.ts";
import type { RunRef } from "../contract.ts";
import { backendOf } from "../send-once.ts";
import type { Context } from "../shell/objects.ts";
import { inTurn } from "../shell/orders.ts";
import { bare, fold, joined, runFolder } from "../tools/paths.ts";
import { type Asking, type Writer, writersInto } from "../writers.ts";
import type { Taken } from "./session.ts";

/** The one file of a run each step writes. */
export const COPY = "outputs/live_edit.fits";
export const copyOf = (dir: string): string => joined(runFolder(dir), COPY);

/**
 * `running`: a step or a file is written, or a session begun, which may write the copy too. `open`: no answer came, so it
 * may still be. `idle`: a session is open and writes nothing now.
 */
export type EditState = "running" | "open" | "idle";
type Edit = { readonly backend: string; readonly path: string; readonly state: EditState };
const edits = new Map<object, Edit>();

/** What the editors do at the backend `address`, by the file they write. */
export const editsAt = (address: string): Edit[] =>
	[...edits.values()].filter(({ backend }) => backend === backendOf(address));

/** Notes for the editor `whose` what it does in the run at `dir`, undefined for nothing any more. */
export function note(whose: object, address: string, dir: string, state: EditState | undefined): void {
	if (state === undefined) edits.delete(whose);
	else edits.set(whose, { backend: backendOf(address), path: copyOf(dir), state });
}

/** Whether a tool writes the copy, or with `picture` one of the files the backend may read as the result. */
function meets({ path }: Writer, dir: string, picture: readonly string[]): boolean {
	// What a tool's order is held by lacks the suffix.
	const written = fold(bare(path));
	return [COPY, ...picture].some((file) => fold(bare(joined(runFolder(dir), file))) === written);
}

export type Claim = {
	readonly whose: object;
	readonly run: RunRef;
	/** The run's files when a session is begun, which reads the result; undefined for what only writes. */
	readonly reads?: Parameters<typeof editorPicks>[0];
};

/**
 * Takes the run's folder for the editor, or says who has it. Asked in turn with every start: whoever comes after it sees
 * the editor in `editsAt`. Rejects when the backend can't say who writes there.
 */
export function claim({ whose, run, reads }: Claim, asking: Asking, ctx: Context): Promise<Taken> {
	return inTurn("start", async () => {
		const writers = await writersInto(run.dir, asking, ctx);
		const runs = writers.filter(({ by }) => by === "run");
		if (runs.length > 0) return runs.every(({ state }) => state === "open") ? "sent" : "computing";
		const picture = reads === undefined ? [] : editorPicks(reads);
		if (writers.some((one) => one.by === "tool" && meets(one, run.dir, picture))) return "tool";
		note(whose, asking.address, run.dir, "running");
		return "";
	});
}
