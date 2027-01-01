// The backend's folders to choose from: those it is allowed to read, and no others. It allows none itself. Beside the
// field it is of, or on a phone over the whole page.
import { Button } from "@earendil-works/elanor-react";
import { useEffect, useEffectEvent, useState } from "react";
import type { Listing } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { crumbsOf, usedLately } from "../mobile/crumbs.ts";
import { Full } from "../mobile/full.tsx";
import { useIsPhone, useKept } from "../mobile/shape.ts";
import { useMobileWords } from "../mobile/words.ts";
import { useWords } from "../words.ts";
import styles from "./desk.module.css";
import { GrantFolder } from "./launching.tsx";

type Shown = { readonly kind: "reading" } | Listing | { readonly kind: "refused"; readonly error: string };

type Props = {
	/** Where to begin: a folder, or a file in it. */
	readonly from: string;
	/** Whether a file is chosen, not a folder. */
	readonly files: boolean;
	/** The files to choose from, FITS files when it isn't said. */
	readonly accept?: RegExp;
	readonly onTake: (path: string) => void;
	readonly onClose: () => void;
};

/** The listing shown, and the way to another one. */
function useListing({ from, files, accept = FITS }: Pick<Props, "from" | "files" | "accept">) {
	const { doing } = useDesk();
	const [shown, setShown] = useState<Shown>({ kind: "reading" });
	const show = async (path: string | null) => {
		if (doing === undefined) return;
		setShown({ kind: "reading" });
		const outcome = await doing.browse(path, files);
		setShown(outcome.ok ? outcome.value : { kind: "refused", error: outcome.error });
	};
	// A file's folder; a path the backend can't show begins at the top.
	const typed = files ? from.replace(/[\\/][^\\/]*$/, "") : from;
	const begin = useEffectEvent(async () => {
		const outcome = typed === "" ? undefined : await doing?.browse(typed, files);
		if (outcome?.ok && outcome.value.kind === "listed") setShown(outcome.value);
		else await show(null);
	});
	useEffect(() => {
		void begin();
	}, []);
	const items = shown.kind === "listed" ? shown.items.filter(({ folder, name }) => folder || accept.test(name)) : [];
	return { shown, show, items, typed };
}
type Listed = ReturnType<typeof useListing>;

export function FolderPicker(props: Props) {
	const isPhone = useIsPhone();
	return isPhone ? <FolderPage {...props} /> : <FolderField {...props} />;
}

/** What stands in the place of the list when there is none. */
function Trouble({ shown }: { readonly shown: Shown }) {
	const t = useWords();
	return (
		<>
			{shown.kind === "reading" && <output>{t("folderReading")}</output>}
			{shown.kind === "failed" && <p role="alert">{t("folderFailed")}</p>}
			{shown.kind === "denied" && <p role="alert">{t("folderDenied")}</p>}
			{shown.kind === "refused" && <p role="alert">{shown.error || t("folderFailed")}</p>}
		</>
	);
}

function Items({ items, show, onTake }: Pick<Listed, "items" | "show"> & Pick<Props, "onTake">) {
	const t = useWords();
	return (
		<>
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
	);
}

function FolderField(props: Props) {
	const { files, onTake, onClose } = props;
	const t = useWords();
	const { shown, show, items, typed } = useListing(props);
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
			<Trouble shown={shown} />
			{shown.kind === "listed" && (
				<>
					{shown.path !== "" && <p className={styles.here}>{shown.path}</p>}
					<Items items={items} onTake={onTake} show={show} />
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

const listOf = (stored: unknown): readonly string[] =>
	Array.isArray(stored) ? stored.filter((one): one is string => typeof one === "string") : [];

/** With the way to where one is, the folders used lately on this device, and the folder taken at the lower edge. */
function FolderPage(props: Props) {
	const { files, onTake, onClose } = props;
	const [t, m] = [useWords(), useMobileWords()];
	const { doing } = useDesk();
	const { shown, show, items, typed } = useListing(props);
	const [lately, setLately] = useKept("folders", listOf);
	const [roots, setRoots] = useState<readonly string[]>([]);
	const look = useEffectEvent(async () => {
		const outcome = await doing?.browse(null, files);
		if (outcome?.ok) setRoots(outcome.value.items.filter(({ folder }) => folder).map(({ path }) => path));
	});
	useEffect(() => {
		void look();
	}, []);
	const here = shown.kind === "listed" || shown.kind === "denied" ? shown.path : "";
	const crumbs = crumbsOf(here, roots);
	const take = (path: string) => {
		const folder = files ? path.replace(/[\\/][^\\/]*$/, "") : path;
		setLately(usedLately(lately, folder));
		onTake(path);
	};
	// What is no longer allowed, or of another backend, would lead nowhere.
	const offered = lately.filter((path) => path !== here && crumbsOf(path, roots).length > 0);
	return (
		<Full
			foot={
				files ? undefined : (
					<Button
						data-take-folder=""
						disabled={shown.kind !== "listed" || here === ""}
						hierarchy="primary"
						onClick={() => take(here)}
					>
						{t("folderTake")}
					</Button>
				)
			}
			onClose={onClose}
			title={m("folderTitle", files)}
		>
			<div className={styles.folders} data-folder-picker="">
				<nav aria-label={m("folderPath")} className={styles.crumbs}>
					<button
						aria-current={here === "" ? "page" : undefined}
						data-crumb=""
						onClick={() => void show(null)}
						type="button"
					>
						{m("folderAll")}
					</button>
					{crumbs.map(({ name, path }, at) => (
						<button
							aria-current={at === crumbs.length - 1 ? "page" : undefined}
							data-crumb={path}
							key={path}
							onClick={() => void show(path)}
							type="button"
						>
							{name}
						</button>
					))}
				</nav>
				{offered.length > 0 && (
					<fieldset className={styles.lately}>
						<legend>{m("folderRecent")}</legend>
						{offered.map((path) => (
							<button
								className={styles.chip}
								data-lately={path}
								key={path}
								onClick={() => void show(path)}
								type="button"
							>
								{/[^\\/]*$/.exec(path)![0] || path}
							</button>
						))}
					</fieldset>
				)}
				<Trouble shown={shown} />
				{shown.kind === "listed" && <Items items={items} onTake={take} show={show} />}
				<small className={styles.quiet}>{t("folderOnly")}</small>
				<GrantFolder from={shown.kind === "denied" ? shown.path : typed} onGranted={(path) => void show(path)} />
			</div>
		</Full>
	);
}

const FITS = /\.(fits?|fts)(\.fz)?$/i;
