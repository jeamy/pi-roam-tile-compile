// What a question can be about, as the backend writes it: its form, and the text that goes along to find the place.
import type { Draft, Run } from "../contract.ts";
import { sameRun } from "../contract.ts";
import type { Subject } from "./model.ts";

export type Form =
	| { readonly ok: true; readonly form: string; readonly draft: string | null; readonly selection: string }
	| { readonly ok: false; readonly code: string };

const no = (code: string): Form => ({ ok: false, code });

/**
 * The backend's form of `subject`. It names a run by its id alone, while the table knows its folder: where two runs share
 * an id, or the id would be read as something else, there is none. `session`: the live editor's, `""` while it is closed.
 */
export function formOf(subject: Subject, runs: readonly Run[], { edits }: Draft, session = ""): Form {
	const yes = (form: string, more: { draft?: string | null; selection?: string } = {}): Form => ({
		...{ ok: true, form, draft: null, selection: "" },
		...more,
	});
	if (subject.kind === "param") {
		const { path } = subject;
		return yes(`config:${path}`, { draft: Object.hasOwn(edits, path) ? edits[path]!.json : null });
	}
	if (subject.kind === "edit") return session === "" ? no("EDITOR_CLOSED") : yes(`live:${session}:bild`);
	const { id } = subject.run;
	if (!runs.some((run) => sameRun(run, subject.run))) return no("RUN_NOT_LISTED");
	if (runs.filter((run) => run.id === id).length > 1 || id.includes(":")) return no("RUN_AMBIGUOUS");
	switch (subject.kind) {
		case "run":
			return yes(`lauf:${id}`);
		case "phase":
			return yes(`phase:${id}:${subject.phase}`);
		case "log":
			// Without a line's number the backend looks for the text itself.
			return yes(`log:${id}:0`, { selection: subject.text });
		case "file":
			return yes(`artefakt:${id}:${subject.path}`);
	}
}

/** The kind of a form: `config`, `lauf`, `phase`, `log`, `artefakt`, `scan` or `live`. */
export const kindOf = (form: string): string => form.split(":", 1)[0]!;
