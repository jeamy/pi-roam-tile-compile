// The programs a config would have the backend run otherwise than the saved one, shown before it is saved or resumed. One
// that no owner let through isn't sent; the owner's word is given here.
import { Button } from "@earendil-works/elanor-react";
import { ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { ProgramChange } from "../programs.ts";
import { useWords } from "../words.ts";
import styles from "./desk.module.css";

export function Programs(props: {
	readonly list: readonly ProgramChange[];
	/** Gives the owner's word; answers why it was refused, `""` when it was taken. Undefined: the list alone. */
	readonly confirm?: (change: ProgramChange) => Promise<string>;
}) {
	const { list, confirm } = props;
	const t = useWords();
	const [error, setError] = useState("");
	if (list.length === 0) return null;
	return (
		<div data-programs="">
			<h4>{t("programs")}</h4>
			<ul className={styles.plain}>
				{list.map((change) => (
					<li data-program={change.key} key={change.key}>
						<code>{change.key}</code>: <code>{change.value === "" ? t("programDefault") : change.value}</code>
						{!change.confirmed && <p className={styles.warning}>{t("programUnconfirmed")}</p>}
						{!change.confirmed && confirm !== undefined && (
							<Button
								data-confirm-program={change.key}
								hierarchy="secondary"
								onClick={() => void confirm(change).then(setError)}
							>
								{t("programConfirm")}
							</Button>
						)}
					</li>
				))}
			</ul>
			<ErrorLine text={error} />
		</div>
	);
}
