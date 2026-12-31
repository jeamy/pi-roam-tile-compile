// The tools' own fields: a picture, chosen from the shown run or from the backend's folders, and how the form is set.
import { Button } from "@earendil-works/elanor-react";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type Outcome, useDesk } from "../desk.tsx";
import { Labelled, PathField } from "../tiles/fields.tsx";
import { FolderPicker } from "../tiles/folder-picker.tsx";
import type { ToolFormPart } from "./model.ts";
import { joined } from "./paths.ts";
import { useTools } from "./state.tsx";
import type { SetValues } from "./value-list.tsx";
import { useToolWords } from "./words.ts";

/** Sets a part of the form for everyone at the table; `isOff` for a reader. */
export function useFormEdit() {
	const { edit } = useTools();
	const { overlap } = useAction(edit);
	const set = async (part: ToolFormPart): Promise<Outcome<null>> => {
		if (edit === undefined) return { ok: false, error: "" };
		const trimmed = Object.fromEntries(
			Object.entries(part).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]),
		) as ToolFormPart;
		const result = await overlap((ctx) => edit.setToolForm(trimmed, ctx));
		return result.kind === "done"
			? { ok: true, value: null }
			: { ok: false, error: result.kind === "failed" ? result.error : "" };
	};
	return Object.assign(set, { isOff: edit === undefined });
}

/** Sets values of a tool's own; undefined for a reader. */
export function useSetValues(of: "pcc" | "stack"): SetValues | undefined {
	const { edit } = useTools();
	const { overlap } = useAction(edit);
	if (edit === undefined) return undefined;
	return async (changes) => {
		const result = await overlap((ctx) => edit.setToolValues({ of, changes }, ctx));
		if (result.kind === "done") return { ok: true, value: null };
		return { ok: false, error: result.kind === "failed" ? result.error : "" };
	};
}

export function PictureField(props: {
	readonly label: string;
	readonly field: string;
	readonly value: string;
	readonly onTake: (path: string) => Promise<Outcome<null>>;
}) {
	const { label, field, value, onTake } = props;
	const w = useToolWords();
	const { monitor, edit } = useTools();
	const { machine } = useDesk();
	const [open, setOpen] = useState(false);
	return (
		<Labelled label={label}>
			{(id) => (
				<>
					<PathField disabled={edit === undefined} field={field} files id={id} onTake={onTake} value={value} />
					{monitor !== null && machine && edit !== undefined && (
						<div>
							<Button
								aria-expanded={open}
								data-from-run={field}
								density="compact"
								hierarchy="tertiary"
								onClick={() => setOpen(!open)}
							>
								{`${w("fromRun")}: ${monitor.run.name}`}
							</Button>
						</div>
					)}
					{open && monitor !== null && (
						<FolderPicker
							files
							from={joined(joined(monitor.run.dir, "outputs"), "x")}
							onClose={() => setOpen(false)}
							onTake={(path) => {
								setOpen(false);
								void onTake(path);
							}}
						/>
					)}
				</>
			)}
		</Labelled>
	);
}
