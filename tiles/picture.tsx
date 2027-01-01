// The run's result picture, wherever a tile shows it.
import { Button } from "@earendil-works/elanor-react";
import { useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { AskAi } from "../ai/tile.tsx";
import type { Monitor } from "../contract.ts";
import editor from "../editor/editor.module.css";
import { Viewer } from "../editor/viewer.tsx";
import { Full, useFull } from "../mobile/full.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { edgeFor, sized } from "../picture-sizes.ts";
import { useAction } from "../shell/page.ts";
import type { Reading } from "../table-view.tsx";
import { useWords } from "../words.ts";
import { RunIsOver } from "./parts.tsx";
import styles from "./tiles.module.css";

type Shown = {
	/** Whether the backend answers. */
	readonly online: boolean;
	readonly read: Reading | undefined;
};

export function ResultPicture({ monitor: { picture, run, state }, ...shown }: Shown & { readonly monitor: Monitor }) {
	const t = useWords();
	const over = useContext(RunIsOver);
	if (picture === null) return <p className={styles.quiet}>{t(over ? "noPictureLeft" : "noPicture")}</p>;
	return (
		<div className={styles.pictured}>
			{state === "live" && (
				<p className={styles.previous} data-previous="">
					{t("previousPicture")}
				</p>
			)}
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
export function Picture(
	props: Shown & {
		readonly pictureKey: string;
		readonly alt: string;
		/** Without a way to have it large. */
		readonly plain?: boolean;
	},
) {
	const { pictureKey, alt, read, online, plain = false } = props;
	const t = useWords();
	const action = useAction(read);
	const [state, setState] = useState<PictureState>({ kind: "reading" });
	const [shown, setShown] = useState(false);
	const [tried, setTry] = useState(0);
	const frame = useRef<HTMLDivElement>(null);
	const isTouched = useIsTouched();
	const full = useFull();
	const [size, setSize] = useState<{ readonly width: number; readonly height: number }>();
	const load = useEffectEvent(async (_try: number, _online: boolean) => {
		// Asked now it would only fail; it is asked for once the backend is back.
		if (read === undefined || !online || shown) return;
		setState({ kind: "reading" });
		const key = sized(pictureKey, edgeFor(frame.current?.clientWidth ?? 0, devicePixelRatio));
		const result = await action.overlap((ctx) => read.pictureUrl({ key }, ctx));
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
		<div className={styles.picture} data-shown={shown ? "" : undefined} ref={frame}>
			{!shown && <output>{t(online ? "pictureReading" : "waiting")}</output>}
			{state.kind === "ready" && (
				<img
					alt={alt}
					onError={() => setState({ kind: "failed" })}
					onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => {
						setSize({ width, height });
						setShown(true);
					}}
					src={state.url}
				/>
			)}
			{isTouched && shown && !plain && (
				<button aria-label={t("pictureLarge")} data-picture-large="" onClick={full.show} type="button" />
			)}
			{full.isOpen && size !== undefined && state.kind === "ready" && (
				<Full isWhole onClose={full.close} title={alt}>
					<Large alt={alt} first={state.url} pictureKey={pictureKey} read={read} {...size} />
				</Full>
			)}
		</div>
	);
}

/** The picture over the whole page, enlarged by two fingers; a larger one is fetched as it is. `first`: the one there. */
function Large(props: {
	readonly read: Reading | undefined;
	readonly pictureKey: string;
	readonly alt: string;
	readonly first: string;
	readonly width: number;
	readonly height: number;
}) {
	const { read, pictureKey, alt, first, width, height } = props;
	const [edge, setEdge] = useState(0);
	const { url } = useResultUrl(read, edge === 0 ? "" : sized(pictureKey, edge));
	const [last, setLast] = useState(first);
	useEffect(() => {
		if (url !== "") setLast(url);
	}, [url]);
	const grow = useCallback((seen: number) => setEdge((now) => Math.max(now, edgeFor(seen, 1))), []);
	return (
		<div className={editor.whole}>
			<Viewer alt={alt} height={height} onEdge={grow} url={last} width={width} />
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
