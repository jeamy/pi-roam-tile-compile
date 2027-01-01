// The pictures the backend kept aside before it made the working copy anew: each as large as the result, each deleted by
// itself once a person says so.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { ConfirmSheet } from "../shell/page.ts";
import { useWords } from "../words.ts";
import type { OldCopies } from "./model.ts";
import { memoryWords } from "./notes.tsx";
import styles from "./old-copies.module.css";
import { useEditorWords } from "./words.ts";

export function OldCopyList({
	old,
	onDelete,
}: {
	readonly old: OldCopies;
	/** Absent for who may not edit. */
	readonly onDelete: ((file: string) => Promise<unknown>) | undefined;
}) {
	const t = useWords();
	const e = useEditorWords();
	const [asked, setAsked] = useState<string>();
	return (
		<div data-old-copies="">
			<p className={styles.note}>{e("oldCopies", old.count, memoryWords(t, old.bytes))}</p>
			<ul className={styles.list}>
				{(old.files ?? []).map(({ file, bytes, inUse }) => (
					<li data-old-copy={file} key={file}>
						<code>{file}</code>
						<span className={styles.note}>{memoryWords(t, bytes)}</span>
						{inUse ? (
							<span className={styles.note}>{e("copyInUse")}</span>
						) : (
							onDelete !== undefined && (
								<Button
									data-delete-copy=""
									density="compact"
									hierarchy="tertiary"
									onClick={() => setAsked(file)}
								>
									{e("deleteCopy")}
								</Button>
							)
						)}
					</li>
				))}
			</ul>
			{asked !== undefined && onDelete !== undefined && (
				<ConfirmSheet
					act={e("deleteCopy")}
					data={{ "data-delete-copy-confirm": "" }}
					onClose={() => setAsked(undefined)}
					onConfirm={async () => {
						await onDelete(asked);
						setAsked(undefined);
					}}
					text={e("deleteCopyText")}
					title={e("deleteCopyTitle", asked)}
				/>
			)}
		</div>
	);
}
