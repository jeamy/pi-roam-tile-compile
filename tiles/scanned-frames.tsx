// The files a scan looked at, one by one, so that the one out of line is found.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import type { ScannedFrame } from "../contract.ts";
import { filesMessages } from "../files-messages.ts";
import { type Odd, oddsOf } from "../frame-odds.ts";
import { useMessages } from "../shell/page.ts";
import { useWords } from "../words.ts";
import styles from "./scanned-frames.module.css";

export function ScannedFrames({ frames, total }: { readonly frames: readonly ScannedFrame[]; readonly total: number }) {
	const m = useMessages(filesMessages).t;
	const t = useWords();
	const [open, setOpen] = useState(false);
	const [onlyOdd, setOnlyOdd] = useState(false);
	if (!open) {
		return (
			<Button data-scan-files="" density="compact" hierarchy="secondary" onClick={() => setOpen(true)}>
				{m("frames", frames.length)}
			</Button>
		);
	}
	const odds = oddsOf(frames);
	const rows = frames.map((frame, at) => ({ frame, at, odd: odds[at]! }));
	const marked = rows.filter(({ odd }) => odd.size > 0).length;
	const folders = new Set(frames.map(({ folder }) => folder)).size > 1;
	const number = (value: number | null) => (value === null ? "–" : t("number", value, 2));
	const cell = (odd: ReadonlySet<Odd>, of: Odd, text: string) => (
		<td className={odd.has(of) ? styles.odd : undefined} data-odd={odd.has(of) ? "" : undefined}>
			{text}
		</td>
	);
	return (
		<div data-scanned-frames="">
			{frames.length < total && <p className={styles.note}>{m("framesKept", frames.length, total)}</p>}
			{marked > 0 && (
				<>
					<p className={styles.note}>{m("odd")}</p>
					<label className={styles.tick}>
						<input
							checked={onlyOdd}
							data-only-odd=""
							onChange={(event) => setOnlyOdd(event.currentTarget.checked)}
							type="checkbox"
						/>
						{m("onlyOdd")} ({marked})
					</label>
				</>
			)}
			{/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls by keys */}
			<section aria-label={m("name")} className={styles.scroll} tabIndex={0}>
				<table>
					<thead>
						<tr>
							{(["name", "camera", "exposure", "gain", "temperature"] as const).map((of) => (
								<th key={of} scope="col">
									{m(of)}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows
							.filter(({ odd }) => !onlyOdd || odd.size > 0)
							.map(({ frame, at, odd }) => (
								<tr key={at}>
									<th scope="row">{folders ? `${frame.folder}/${frame.name}` : frame.name}</th>
									{cell(odd, "camera", frame.camera || "–")}
									{cell(odd, "exposure", number(frame.exposure))}
									{cell(odd, "gain", number(frame.gain))}
									{cell(odd, "temperature", number(frame.temperature))}
								</tr>
							))}
					</tbody>
				</table>
			</section>
		</div>
	);
}
