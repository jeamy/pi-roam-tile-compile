// The run's result picture, wherever a tile shows it.
import { Button } from "@earendil-works/elanor-react";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useContext, useEffect, useEffectEvent, useState } from "react";
import { AskAi } from "../ai/tile.tsx";
import type { Monitor } from "../contract.ts";
import type { Reading } from "../table-view.tsx";
import { useWords } from "../words.ts";
import { RunIsOver } from "./parts.tsx";
import styles from "./tiles.module.css";

type Shown = {
	/** Whether the backend answers. */
	readonly online: boolean;
	readonly read: Reading | undefined;
};

export function ResultPicture({ monitor: { picture, run }, ...shown }: Shown & { readonly monitor: Monitor }) {
	const t = useWords();
	const over = useContext(RunIsOver);
	if (picture === null) return <p className={styles.quiet}>{t(over ? "noPictureLeft" : "noPicture")}</p>;
	return (
		<div className={styles.pictured}>
			<Picture {...shown} alt={t("picture", run.name)} key={picture.key} pictureKey={picture.key} />
			<AskAi
				subject={{ kind: "file", run: { id: run.id, dir: run.dir }, path: picture.file }}
				title={picture.file}
			/>
		</div>
	);
}

type PictureState = { readonly kind: "reading" | "failed" } | { readonly kind: "ready"; readonly url: string };

/** The result picture, over the plugin's own route; its address signs in this page alone, so it is asked for first. */
function Picture(props: Shown & { readonly pictureKey: string; readonly alt: string }) {
	const { pictureKey, alt, read, online } = props;
	const t = useWords();
	const action = useAction(read);
	const [state, setState] = useState<PictureState>({ kind: "reading" });
	const [shown, setShown] = useState(false);
	const [tried, setTry] = useState(0);
	const load = useEffectEvent(async (_try: number, _online: boolean) => {
		// Asked now it would only fail; it is asked for once the backend is back.
		if (read === undefined || !online || shown) return;
		setState({ kind: "reading" });
		const result = await action.overlap((ctx) => read.pictureUrl({ key: pictureKey }, ctx));
		if (result.kind === "done") setState({ kind: "ready", url: result.value });
		else if (result.kind === "failed") setState({ kind: "failed" });
	});
	useEffect(() => {
		void load(tried, online);
	}, [tried, online]);
	if (state.kind === "failed") {
		return (
			<div className={styles.picture}>
				<p>{t("pictureFailed")}</p>
				<Button hierarchy="secondary" onClick={() => setTry((n) => n + 1)}>
					{t("again")}
				</Button>
			</div>
		);
	}
	return (
		<div className={styles.picture} data-shown={shown ? "" : undefined}>
			{!shown && <output>{t(online ? "pictureReading" : "waiting")}</output>}
			{state.kind === "ready" && (
				<img alt={alt} onError={() => setState({ kind: "failed" })} onLoad={() => setShown(true)} src={state.url} />
			)}
		</div>
	);
}

/** The address of the result picture with `key`, `""` until it is there. */
export function useResultUrl(
	read: Reading | undefined,
	key: string,
): { readonly url: string; readonly failed: boolean } {
	const { overlap } = useAction(read);
	const [found, setFound] = useState({ key: "", url: "", failed: false });
	useEffect(() => {
		if (read === undefined || key === "") return;
		let over = false;
		void overlap((ctx) => read.pictureUrl({ key }, ctx)).then((result) => {
			if (!over)
				setFound({ key, url: result.kind === "done" ? result.value : "", failed: result.kind === "failed" });
		});
		return () => {
			over = true;
		};
	}, [read, key, overlap]);
	return found.key === key ? found : { url: "", failed: false };
}
