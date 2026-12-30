// What the tiles share: a list of facts, and how a value that isn't there is said.
import { createContext, Fragment, type ReactNode, useContext } from "react";
import { useWords } from "../words.ts";
import styles from "./tiles.module.css";

/** Whether what is drawn belongs to a run that is over and was read since: what it doesn't have then won't come any more. */
export const RunIsOver = createContext(false);

/** In the place of a value the run doesn't have, or not yet. */
export function NotYet() {
	const t = useWords();
	return <span className={styles.quiet}>{t(useContext(RunIsOver) ? "notThere" : "notYet")}</span>;
}

export function Facts({ rows }: { readonly rows: readonly (readonly [name: string, value: ReactNode])[] }) {
	return (
		<dl className={styles.facts}>
			{rows.map(([name, value]) => (
				<Fragment key={name}>
					<dt>{name}</dt>
					<dd>{value}</dd>
				</Fragment>
			))}
		</dl>
	);
}

/** A measure with its unit, or in words that there is none. */
export function Measure({
	value,
	digits,
	px,
}: {
	readonly value: number | null;
	readonly digits: number;
	readonly px?: true;
}) {
	const t = useWords();
	if (value === null) return <span className={styles.quiet}>{t("notMeasured")}</span>;
	const text = t("number", value, digits);
	return px ? t("px", text) : text;
}

export function Panel({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className={styles.panel}>
			<h3>{title}</h3>
			{children}
		</section>
	);
}
