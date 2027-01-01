// The histogram of the picture a preview shows, per colour channel: counted in the browser, the backend isn't asked.
import { useEffect, useState } from "react";
import { useMessages } from "../shell/page.ts";
import { useWords } from "../words.ts";
import styles from "./draw.module.css";
import { drawMessages } from "./draw-messages.ts";
import { marksOf, outlineOf, TONES, type Tones, tonesOf } from "./tones.ts";

const HIGH = 96;
const CHANNELS = ["R", "G", "B"] as const;

/** The tones of the picture at `url`: the last ones until they are counted, `null` when they can't be. */
function useTones(url: string): Tones | null | undefined {
	const [tones, setTones] = useState<Tones | null>();
	useEffect(() => {
		if (url === "") return;
		let over = false;
		const image = new Image();
		image.onload = () => {
			if (over) return;
			const canvas = document.createElement("canvas");
			[canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
			const context = canvas.getContext("2d", { willReadFrequently: true });
			try {
				context?.drawImage(image, 0, 0);
				const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data;
				setTones(pixels === undefined ? null : tonesOf(pixels));
			} catch {
				// Some browsers keep a page from reading pictures back.
				setTones(null);
			}
		};
		image.src = url;
		return () => {
			over = true;
		};
	}, [url]);
	return url === "" ? undefined : tones;
}

export function Histogram({ url, view }: { readonly url: string; readonly view: string }) {
	const { t: d } = useMessages(drawMessages);
	const t = useWords();
	const tones = useTones(url);
	return (
		<section className={styles.histogram} data-histogram={tones ? "" : undefined}>
			<h3>{d("histogram", view)}</h3>
			<svg
				aria-label={d("histogramOf", view)}
				className={styles.tones}
				preserveAspectRatio="none"
				role="img"
				viewBox={`0 0 ${TONES} ${HIGH}`}
			>
				{tones && CHANNELS.map((name, at) => <path d={outlineOf(tones, at, HIGH)} data-tone={name} key={name} />)}
			</svg>
			{tones === null ? (
				<p>{d("histogramNone")}</p>
			) : (
				<table>
					<thead>
						<tr>
							{(["channel", "black", "median", "white"] as const).map((name) => (
								<th key={name} scope="col">
									{d(name)}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{CHANNELS.map((name, at) => {
							const marks = tones && marksOf(tones, at);
							const share = (value: number | undefined) =>
								value === undefined ? "–" : `${t("number", value * 100, 2)} %`;
							return (
								<tr data-tones-of={name} key={name}>
									<th scope="row">
										<i data-tone={name} /> {name}
									</th>
									<td>{share(marks?.black)}</td>
									<td>{marks?.median ?? "–"}</td>
									<td>{share(marks?.white)}</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			)}
			<p className={styles.quiet}>{d("histogramNote")}</p>
		</section>
	);
}
