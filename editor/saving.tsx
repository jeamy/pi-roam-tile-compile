// What leaves the editor for good, each with its name shown before it is written: presets, and the picture as a file.

import { Button } from "@earendil-works/elanor-react";
import { useEffect, useEffectEvent, useState } from "react";
import { type Exporting, useCarry } from "../ai/acting-card.tsx";
import { AiTalk } from "../ai/own.ts";
import { useAi } from "../ai/state.tsx";
import { useAction, useHeld } from "../shell/page.ts";
import styles from "./editor.module.css";
import type { Done, Editor } from "./model.ts";
import { presetId } from "./operations.ts";
import type { Orders } from "./state.tsx";
import { useEditorWords } from "./words.ts";

type Props = { readonly editor: Editor; readonly orders: Orders; readonly busy: boolean };

export function Presets({ editor: { presets, picture: seen, steps }, orders, busy }: Props) {
	const e = useEditorWords();
	const [chosen, choose] = useState("");
	const [name, setName] = useState("");
	const [said, setSaid] = useState("");
	const id = presetId(name);
	const file = `${id}.json`;
	const taken = presets.some((preset) => preset.id === id);
	const there = presets.some((preset) => preset.id === chosen);
	const save = async () => {
		const done = await orders.give({ kind: "savePreset", seen, name: name.trim(), replace: taken });
		if (done?.kind === "done") {
			setName("");
			setSaid(e("presetSaved", done.file));
		} else setSaid(done?.kind === "taken" && !done.exists ? e("presetGone") : "");
	};
	return (
		<section className={styles.part} data-presets="">
			<h3>{e("presets")}</h3>
			<div className={styles.row}>
				<select
					aria-label={e("presetChoose")}
					onChange={(event) => choose(event.currentTarget.value)}
					value={there ? chosen : ""}
				>
					<option value="">{e("presetChoose")}</option>
					{presets.map((preset) => (
						<option key={preset.id} value={preset.id}>
							{e("presetItem", preset.name, preset.steps)}
						</option>
					))}
				</select>
				<Button
					data-preset-apply=""
					disabled={busy || !there}
					hierarchy="secondary"
					onClick={() => void orders.give({ kind: "applyPreset", seen, id: chosen })}
				>
					{e("presetApply")}
				</Button>
			</div>
			<p className={styles.quiet}>{e("presetHint")}</p>
			<div className={styles.row}>
				<input
					aria-label={e("presetName")}
					className={styles.text}
					data-preset-name=""
					maxLength={200}
					onChange={(event) => {
						setName(event.currentTarget.value);
						setSaid("");
					}}
					placeholder={e("presetName")}
					value={name}
				/>
				<Button
					data-preset-save=""
					disabled={busy || id === "" || steps.length === 0}
					hierarchy="secondary"
					onClick={() => void save()}
				>
					{e(taken && id !== "" ? "presetReplace" : "presetSave")}
				</Button>
			</div>
			{id !== "" && (
				<p className={taken ? styles.warning : styles.quiet} data-preset-file="">
					{taken ? e("presetTaken", file) : e("presetFile", file)}
				</p>
			)}
			<output data-preset-said="">{said}</output>
		</section>
	);
}

type Asked = { readonly format: "png" | "fits"; readonly seen: string; readonly done: Done };

const NONE = [] as const;

export function Export({ editor: { picture: seen }, orders, busy }: Props) {
	const e = useEditorWords();
	const [asked, setAsked] = useState<Asked>();
	const [said, setSaid] = useState("");
	const ask = async (format: "png" | "fits") => {
		setSaid("");
		const done = await orders.give({ kind: "export", seen, format, sure: false, replace: false });
		setAsked(done?.kind === "ask" ? { format, seen, done } : undefined);
	};
	const write = async ({ format, done: { exists } }: Asked) => {
		const done = await orders.give({ kind: "export", seen, format, sure: true, replace: exists });
		setAsked(undefined);
		if (done?.kind === "done") {
			setSaid(e("exported", done.file));
			// Done here, so it must not be done once more from the card.
			if (card !== "" && talk.kind === "ready") void dismiss.run((ctx) => talk.held.plain.dismiss({ card }, ctx));
		} else if (done?.kind === "taken") setSaid(e("exportChanged"));
	};
	// A card of the AI asks for an export: its question is the same, and only a press writes.
	const { exporting, toExport } = useCarry();
	const { where } = useAi();
	const talk = useHeld(AiTalk, where, NONE);
	const [card, setCard] = useState("");
	const dismiss = useAction(talk.kind === "ready" ? talk.held : undefined);
	const take = useEffectEvent(({ card, format }: Exporting) => {
		setCard(card);
		toExport(undefined);
		void ask(format);
	});
	useEffect(() => {
		if (exporting !== undefined && !busy) take(exporting);
	}, [exporting, busy]);
	// Asked of another picture, it counts no more.
	const open = asked?.seen === seen ? asked : undefined;
	return (
		<section className={styles.part} data-export="">
			<h3>{e("export")}</h3>
			<p className={styles.quiet}>{e("exportHint")}</p>
			<div className={styles.row}>
				{(["png", "fits"] as const).map((format) => (
					<Button
						data-format={format}
						disabled={busy}
						hierarchy="secondary"
						key={format}
						onClick={() => void ask(format)}
					>
						{format.toUpperCase()}
					</Button>
				))}
			</div>
			{open !== undefined && (
				<div className={styles.asked} data-export-asked="">
					<p className={open.done.exists ? styles.warning : undefined}>
						{e(open.done.exists ? "exportTaken" : "exportAsk", open.done.file)}
					</p>
					<div className={styles.row}>
						<Button data-export-write="" disabled={busy} hierarchy="primary" onClick={() => void write(open)}>
							{e(open.done.exists ? "exportReplace" : "exportNow")}
						</Button>
						<Button
							hierarchy="secondary"
							onClick={() => {
								setAsked(undefined);
								setCard("");
							}}
						>
							{e("cancel")}
						</Button>
					</div>
				</div>
			)}
			<output data-exported="">{said}</output>
		</section>
	);
}
