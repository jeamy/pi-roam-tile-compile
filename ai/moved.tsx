// A run of the archive: the picture that was archived of it, and telling the archive where its folder was moved to.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { ConfirmSheet, ErrorLine, useAction, useHeld } from "../shell/page.ts";
import desk from "../tiles/desk.module.css";
import type { Learned } from "./model.ts";
import { AiTalk } from "./own.ts";
import styles from "./side.module.css";
import { useAi, useAiWords } from "./state.tsx";

const NONE = [] as const;

export function ArchivedRun({ run, onRelinked }: { readonly run: Learned; readonly onRelinked: () => void }) {
	const a = useAiWords();
	const { where } = useAi();
	const hold = useHeld(AiTalk, where, NONE);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const reading = useAction(held);
	const [picture, setPicture] = useState("");
	const [dir, setDir] = useState("");
	const [asked, setAsked] = useState(false);
	const [done, setDone] = useState(false);
	if (held === undefined) return null;
	const { uid } = run;
	const show = async () => {
		const result = await reading.run((ctx) => held.plain.preview({ uid }, ctx));
		if (result.kind === "done") setPicture(result.value);
	};
	return (
		<div data-ai-archived="">
			{run.preview &&
				(picture === "" ? (
					<Button data-ai-preview="" density="compact" hierarchy="secondary" onClick={() => void show()}>
						{a("previewShow")}
					</Button>
				) : (
					<img alt={a("previewOf", run.run || uid)} className={styles.picture} src={picture} />
				))}
			<ErrorLine text={reading.error} />
			<details>
				<summary>{a("relink")}</summary>
				<p className={desk.quiet}>{a("relinkHint")}</p>
				<label className={styles.relink}>
					{a("relinkDir")}
					<input
						className={desk.input}
						data-ai-relink-dir=""
						onChange={(event) => {
							setDir(event.currentTarget.value);
							setDone(false);
						}}
						value={dir}
					/>
				</label>
				<Button
					data-ai-relink=""
					density="compact"
					disabled={dir.trim() === ""}
					hierarchy="secondary"
					onClick={() => setAsked(true)}
				>
					{a("relink")}
				</Button>
				{done && <output>{a("relinked")}</output>}
			</details>
			{asked && (
				<ConfirmSheet
					act={a("relink")}
					danger={false}
					data={{ "data-ai-relink-confirm": "" }}
					onClose={() => setAsked(false)}
					onConfirm={async (ctx) => {
						await held.plain.relink({ uid, dir: dir.trim() }, ctx);
						setAsked(false);
						setDone(true);
						onRelinked();
					}}
					text={a("relinkText", dir.trim())}
					title={a("relinkTitle", run.run || uid)}
				/>
			)}
		</div>
	);
}
