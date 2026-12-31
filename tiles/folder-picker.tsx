// The backend's folders to choose from: those it is allowed to read, and no others. It allows none itself.
import { Button } from "@earendil-works/elanor-react";
import { useEffect, useEffectEvent, useState } from "react";
import type { Listing } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { useWords } from "../words.ts";
import styles from "./desk.module.css";
import { GrantFolder } from "./launching.tsx";

type Shown = { readonly kind: "reading" } | Listing | { readonly kind: "refused"; readonly error: string };

export function FolderPicker(props: {
	/** Where to begin: a folder, or a file in it. */
	readonly from: string;
	/** Whether a file is chosen, not a folder. */
	readonly files: boolean;
	/** The files to choose from, FITS files when it isn't said. */
	readonly accept?: RegExp;
	readonly onTake: (path: string) => void;
	readonly onClose: () => void;
}) {
	const { from, files, accept = FITS, onTake, onClose } = props;
	const t = useWords();
	const { doing } = useDesk();
	const [shown, setShown] = useState<Shown>({ kind: "reading" });
	const show = async (path: string | null) => {
		if (doing === undefined) return;
		setShown({ kind: "reading" });
		const outcome = await doing.browse(path, files);
		setShown(outcome.ok ? outcome.value : { kind: "refused", error: outcome.error });
	};
	const begin = useEffectEvent(async () => {
		// A file's folder; a path the backend can't show begins at the top.
		const folder = files ? from.replace(/[\\/][^\\/]*$/, "") : from;
		const outcome = folder === "" ? undefined : await doing?.browse(folder, files);
		if (outcome?.ok && outcome.value.kind === "listed") setShown(outcome.value);
		else await show(null);
	});
	useEffect(() => {
		void begin();
	}, []);
	const typed = files ? from.replace(/[\\/][^\\/]*$/, "") : from;
	const items = shown.kind === "listed" ? shown.items.filter(({ folder, name }) => folder || accept.test(name)) : [];
	return (
		<fieldset
			className={styles.picker}
			data-folder-picker=""
			onKeyDown={(event) => {
				if (event.key !== "Escape") return;
				event.stopPropagation();
				onClose();
			}}
		>
			<legend>{t("choose")}</legend>
			{shown.kind === "reading" && <output>{t("folderReading")}</output>}
			{shown.kind === "failed" && <p role="alert">{t("folderFailed")}</p>}
			{shown.kind === "denied" && <p role="alert">{t("folderDenied")}</p>}
			{shown.kind === "refused" && <p role="alert">{shown.error || t("folderFailed")}</p>}
			{shown.kind === "listed" && (
				<>
					{shown.path !== "" && <p className={styles.here}>{shown.path}</p>}
					<ul>
						{items.map(({ name, path, folder }) => (
							<li key={path}>
								<button
									data-folder={folder ? "" : undefined}
									onClick={() => (folder ? void show(path) : onTake(path))}
									type="button"
								>
									{folder ? `${name}/` : name}
								</button>
							</li>
						))}
					</ul>
					{items.length === 0 && <p className={styles.quiet}>{t("folderEmpty")}</p>}
				</>
			)}
			<div className={styles.actions}>
				{shown.kind === "listed" && !files && shown.path !== "" && (
					<Button data-take-folder="" hierarchy="primary" onClick={() => onTake(shown.path)}>
						{t("folderTake")}
					</Button>
				)}
				{shown.kind !== "reading" && !(shown.kind === "listed" && shown.path === "") && (
					<Button hierarchy="secondary" onClick={() => void show(shown.kind === "listed" ? shown.parent : null)}>
						{t("folderUp")}
					</Button>
				)}
				<Button hierarchy="tertiary" onClick={onClose}>
					{t("cancel")}
				</Button>
			</div>
			<small className={styles.quiet}>{t("folderOnly")}</small>
			<GrantFolder from={shown.kind === "denied" ? shown.path : typed} onGranted={(path) => void show(path)} />
		</fieldset>
	);
}

const FITS = /\.(fits?|fts)(\.fz)?$/i;
