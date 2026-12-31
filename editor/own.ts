// The editor on the server: what the table stores of it, and its object.
import { bytes, method, nul, obj, str, union } from "@earendil-works/pi-roam/v1";
import { TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { Done, Editor, KeptEditor, type Left, NO_EDITOR, Order, PreviewArgs, SuggestArgs, Suggested } from "./model.ts";

/** What versions 0.4.0 and 0.5.0 stored: neither what the backend had saved, nor why a session was left. */
export function laterEditor(old: unknown): KeptEditor {
	const kept = old as Omit<KeptEditor, "saved" | "left"> & { left: Omit<Left, "saved" | "why" | "words">[] };
	const left = kept.left.map((one) => ({ ...one, saved: one.steps, why: "others" as const, words: "" }));
	return { ...kept, saved: null, left };
}

/** The steps and what they were made on: they outlive the backend's session. */
export const EditorValue = tileCompilePlugin.thingValue(TableKind, "editor", {
	version: 2,
	schema: KeptEditor,
	empty: NO_EDITOR,
	migrate: laterEditor,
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
		suggest: method(obj({ args: SuggestArgs, caller: str() }), Suggested),
		/** The bytes of the picture with `key`, null when it isn't kept any more. */
		picture: method(obj({ key: str() }), union([bytes(), nul()])),
	},
});
