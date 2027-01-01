// The draft kept under a name of its own. One that exists is replaced only after a question.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { configMessages } from "../config-messages.ts";
import type { Templated } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { ConfirmSheet, useMessages } from "../shell/page.ts";
import styles from "./desk.module.css";

export function Template() {
	const c = useMessages(configMessages).t;
	const { doing, machine } = useDesk();
	const [name, setName] = useState("");
	const [asking, setAsking] = useState(false);
	const [said, setSaid] = useState<{ readonly ok: boolean; readonly words: string }>();
	if (doing === undefined || !machine) return null;
	const told = (kind: Templated["kind"], path: string, errors: readonly string[]) =>
		setSaid({ ok: kind === "saved", words: [c("templated", kind, path), ...errors].join(" ") });
	const save = async () => {
		const outcome = await doing.template(name, false);
		if (!outcome.ok) return setSaid({ ok: false, words: outcome.error });
		const { kind, path, errors } = outcome.value;
		if (kind === "exists") return setAsking(true);
		told(kind, path, errors);
	};
	return (
		<div className={styles.presets} data-template="">
			<h4>{c("template")}</h4>
			<div className={styles.actions}>
				<input
					aria-label={c("templateName")}
					className={styles.input}
					data-template-name=""
					maxLength={100}
					onChange={(event) => setName(event.currentTarget.value)}
					placeholder={c("templateName")}
					value={name}
				/>
				<Button
					data-template-save=""
					disabled={name.trim() === ""}
					hierarchy="secondary"
					onClick={() => void save()}
				>
					{c("template")}
				</Button>
			</div>
			{said !== undefined && <output className={said.ok ? styles.block : styles.error}>{said.words}</output>}
			{asking && (
				<ConfirmSheet
					act={c("templateReplaceGo")}
					data={{ "data-template-replace": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async () => {
						const outcome = await doing.template(name, true);
						if (!outcome.ok) return setSaid({ ok: false, words: outcome.error });
						told(outcome.value.kind, outcome.value.path, outcome.value.errors);
					}}
					text={c("templateReplace", name)}
					title={c("template")}
				/>
			)}
		</div>
	);
}
