// The run's config as text: what a person writes in place of single changes, from the run's own or from a version of it.
// It is only looked at when asked; the plan then shows what it changes and what speaks against it.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { configMessages } from "../config-messages.ts";
import type { RunRef } from "../contract.ts";
import { ErrorLine, useAction, useMessages } from "../shell/page.ts";
import type { Arranger } from "../table-view.tsx";
import { dayAndTime } from "../words.ts";
import styles from "./resume.module.css";

type Version = { readonly id: string; readonly at: string; readonly source: string };

export function ConfigText(props: {
	readonly run: RunRef;
	readonly arrange: Arranger;
	/** The text looked at, null while single changes are chosen. */
	readonly text: string | null;
	readonly onText: (text: string | null) => void;
}) {
	const { run, arrange, text, onText } = props;
	const c = useMessages(configMessages).t;
	const reading = useAction(arrange);
	const [written, setWritten] = useState<string>();
	const [versions, setVersions] = useState<readonly Version[]>([]);
	const load = async (version: string | null) => {
		const result = await reading.run((ctx) => arrange.runConfig({ run, version }, ctx));
		if (result.kind === "done") setWritten(result.value);
	};
	const open = async () => {
		await load(null);
		const result = await reading.overlap((ctx) => arrange.runVersions({ run }, ctx));
		if (result.kind === "done") setVersions(result.value);
	};
	const close = () => {
		setWritten(undefined);
		onText(null);
	};
	const draft = written ?? text;
	return (
		<section className={styles.panel} data-config-text="">
			<h3>{c("asText")}</h3>
			{draft === null ? (
				<Button data-edit-text="" hierarchy="tertiary" onClick={() => void open()} pending={reading.pending}>
					{c("editText")}
				</Button>
			) : (
				<>
					<p className={styles.note}>{c("textHint")}</p>
					{versions.length > 0 && (
						<select
							aria-label={c("fromVersion")}
							data-run-version=""
							onChange={(event) => void load(event.currentTarget.value || null)}
						>
							<option value="">{c("asItIs")}</option>
							{versions.map(({ id, at, source }) => (
								<option key={id} value={id}>
									{dayAndTime(at)}, {c("versionSource", source)}
								</option>
							))}
						</select>
					)}
					<textarea
						aria-label={c("asText")}
						className={styles.text}
						data-text=""
						onChange={(event) => setWritten(event.currentTarget.value)}
						rows={16}
						spellCheck={false}
						value={draft}
						wrap="off"
					/>
					<div className={styles.actions}>
						<Button data-check-text="" hierarchy="secondary" onClick={() => onText(draft)}>
							{c("checkText")}
						</Button>
						<Button data-leave-text="" hierarchy="tertiary" onClick={close}>
							{c("leaveText")}
						</Button>
					</div>
				</>
			)}
			<ErrorLine text={reading.error} />
		</section>
	);
}
