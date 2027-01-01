// The editor on the server: what the table stores of it, and its object.

import { TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { bool, bytes, method, nul, obj, str, union } from "../shell/objects.ts";
import {
	Done,
	Editor,
	KeptEditor,
	type Left,
	NO_EDITOR,
	Order,
	PreviewArgs,
	Step,
	SuggestArgs,
	Suggested,
} from "./model.ts";

/** What versions 0.4.0 and 0.5.0 stored: neither what the backend had saved, nor why a session was left. */
export function laterEditor(old: unknown): KeptEditor {
	const kept = old as Omit<KeptEditor, "saved" | "left"> & { left: Omit<Left, "saved" | "why" | "words">[] };
	const left = kept.left.map((one) => ({ ...one, saved: one.steps, why: "others" as const, words: "" }));
	return { ...kept, saved: null, left };
}

/** The steps and what they were made on: they outlive the backend's session. */
export const EditorValue = tileCompilePlugin.thingValue(TableKind, "editor", {
	version: 3,
	schema: KeptEditor,
	empty: NO_EDITOR,
	// Version 2 had no steps of the AI.
	migrate: (old, from) => (from >= 2 ? (old as KeptEditor) : laterEditor(old)),
});

/** The editor of table `table`: one per table, for everyone at it. */
export const TableEditor = tileCompilePlugin.local("live-editor", {
	version: 1,
	params: { table: TableId },
	members: {
		editor: Editor,
		/** `caller`, here and below: the name its right is asked for again by (`admin.ts`). */
		order: method(obj({ order: Order, caller: str() }), Done),
		look: method(obj({ args: PreviewArgs, caller: str() }), obj({ key: str(), words: str() })),
		/** The backend's session while the editor is open, else `""`. */
		session: method(undefined, str()),
		/** The AI is asked something, or was: what comes into the session meanwhile is its doing. */
		aiActs: method(obj({ acts: bool() })),
		/** A tool of the AI was used on the editor: what it did is taken in. */
		heard: method(),
		/** What the AI asks the page for in `session`: `step` with its values, or `command` for people to set. */
		aiWants: method(obj({ session: str(), step: union([Step, nul()]), command: str(), caller: str() })),
		suggest: method(obj({ args: SuggestArgs, caller: str() }), Suggested),
		/** The bytes of the picture with `key`, null when it isn't kept any more. */
		picture: method(obj({ key: str() }), union([bytes(), nul()])),
	},
});
