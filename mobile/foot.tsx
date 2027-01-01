// What a step is there for, at the lower edge of a phone or a tablet however far the step is scrolled. On a desktop it
// stands where it was written.
import type { ReactNode } from "react";
import styles from "./mobile.module.css";
import { useIsTouched } from "./shape.ts";

/** The last part of a step: a direct child of what is scrolled, or it would leave with the part it is in. */
export function Foot({ children }: { readonly children: ReactNode }) {
	const isTouched = useIsTouched();
	return isTouched ? (
		<div className={styles.foot} data-foot="">
			{children}
		</div>
	) : (
		children
	);
}
