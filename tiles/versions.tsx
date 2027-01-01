// The way back: older versions of the shared config and all defaults, each taken into the draft as changes, where the
// values before and after can be seen before anything is saved.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { configMessages } from "../config-messages.ts";
import { type Outcome, useDesk } from "../desk.tsx";
import { useMessages } from "../shell/page.ts";
import { dayAndTime, useWords } from "../words.ts";
import styles from "./desk.module.css";

type Version = { readonly id: string; readonly at: string; readonly source: string };
type Loaded = { readonly changed: number; readonly unknown: string[]; readonly programs: string[] };

export function Versions() {
	const t = useWords();
	const c = useMessages(configMessages).t;
	const { doing } = useDesk();
	const [list, setList] = useState<readonly Version[]>();
	const [said, setSaid] = useState<{ readonly ok: boolean; readonly words: string }>();
	if (doing === undefined) return null;
	const show = async () => {
		const outcome = await doing.versions();
		if (!outcome.ok) return setSaid({ ok: false, words: outcome.error });
		setList(outcome.value);
		setSaid(undefined);
	};
	const told = (outcome: Outcome<Loaded>) => {
		if (!outcome.ok) return setSaid({ ok: false, words: outcome.error });
		const { changed, unknown, programs } = outcome.value;
		const more = [
			unknown.length === 0 ? "" : t("loadedUnknown", unknown.join(", ")),
			programs.length === 0 ? "" : t("loadedPrograms", programs.join(", ")),
		];
		setSaid({ ok: true, words: [t("loaded", changed), ...more].filter(Boolean).join(" ") });
	};
	return (
		<div className={styles.presets} data-versions="">
			<h4>{c("versions")}</h4>
			<div className={styles.actions}>
				<Button data-show-versions="" density="compact" hierarchy="secondary" onClick={() => void show()}>
					{c("showVersions")}
				</Button>
				<Button
					data-to-defaults=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => void doing.restore(null).then(told)}
				>
					{c("toDefaults")}
				</Button>
			</div>
			{list !== undefined && list.length === 0 && <p className={styles.quiet}>{c("noVersions")}</p>}
			{list !== undefined && list.length > 0 && (
				<ul className={styles.plain}>
					{list.map(({ id, at, source }) => (
						<li className={styles.actions} data-version={id} key={id}>
							<span>
								{dayAndTime(at)}, {c("versionSource", source)}
							</span>
							<Button density="compact" hierarchy="tertiary" onClick={() => void doing.restore(id).then(told)}>
								{c("loadVersion")}
							</Button>
						</li>
					))}
				</ul>
			)}
			<p className={styles.quiet}>{c("versionsHint")}</p>
			{said !== undefined && <output className={said.ok ? styles.block : styles.error}>{said.words}</output>}
		</div>
	);
}
