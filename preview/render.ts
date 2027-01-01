// How the page has previews computed: values set quickly become one question, one is out at a time, and what an older one
// answers doesn't count.

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RunRef } from "../contract.ts";
import { useAction } from "../shell/page.ts";
import type { Arranger, Reading } from "../table-view.tsx";
import type { PreviewKind, Rendered } from "./model.ts";

/** How long a value has to rest before the backend is asked. */
const REST_MS = 300;

export type Rendering = {
	readonly pending: boolean;
	/** The last answer that is none of a picture. */
	readonly trouble: { readonly kind: Rendered["kind"]; readonly words: string } | undefined;
	/** Why the server refused, in words. */
	readonly error: string;
	/** Whether changes are computed by themselves: once a person had one computed. */
	readonly live: boolean;
	readonly compute: () => void;
};

/** `wanted`: the values as one text, `""` while there is nothing to compute with them. `quiet`: only on a press. */
export function useRendering(props: {
	readonly arrange: Arranger | undefined;
	readonly kind: PreviewKind;
	readonly run: RunRef;
	readonly wanted: string;
	readonly quiet: boolean;
}): Rendering {
	const { arrange, kind, run, wanted, quiet } = props;
	const { overlap } = useAction(arrange);
	const [live, setLive] = useState(false);
	const [pending, setPending] = useState(false);
	const [trouble, setTrouble] = useState<Rendering["trouble"]>();
	const [error, setError] = useState("");
	const latest = useRef("");
	/** The last values there was something to compute with. */
	const known = useRef(wanted);
	const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
	const out = useRef(false);

	const ask = useEffectEvent(async (besideRun: boolean) => {
		if (arrange === undefined || out.current) return;
		out.current = true;
		setPending(true);
		let asked = "";
		try {
			while (latest.current !== "" && latest.current !== asked) {
				asked = latest.current;
				const values = JSON.parse(asked) as Record<string, string>;
				const { id, dir } = run;
				const args = { kind, run: { id, dir }, values, besideRun };
				const result = await overlap((ctx) => arrange.renderPreview(args, ctx));
				if (latest.current !== asked) {
					// Beside a run each one is asked for by hand.
					if (besideRun) break;
					continue;
				}
				setError(result.kind === "failed" ? result.error : "");
				// `old` for values that are still wanted: someone else's question at this table took the place of this one.
				const said = result.kind === "done" && result.value.kind !== "done" ? result.value : undefined;
				setTrouble(said);
			}
		} finally {
			out.current = false;
			setPending(false);
		}
	});
	// Whether it is computed by itself is asked when the value has rested: another run may have come and gone meanwhile.
	const rested = useEffectEvent(() => {
		if (live && !quiet) void ask(false);
	});
	useEffect(() => {
		latest.current = wanted;
		// Another run's end, or the run being read again, is no change: nothing is computed for it.
		const changed = wanted !== "" && known.current !== wanted;
		if (wanted !== "") known.current = wanted;
		if (!changed) return;
		clearTimeout(rest.current);
		rest.current = setTimeout(rested, REST_MS);
	}, [wanted]);
	useEffect(
		() => () => {
			latest.current = "";
			clearTimeout(rest.current);
		},
		[],
	);
	const compute = () => {
		// What rests is computed by this press.
		clearTimeout(rest.current);
		setLive(true);
		latest.current = wanted;
		known.current = wanted;
		void ask(quiet);
	};
	return { pending, trouble, error, live, compute };
}

/** The address of a preview's picture, `""` until it is there. The last one stays until then. */
export function usePreviewUrl(read: Reading | undefined, key: string): string {
	const { overlap } = useAction(read);
	const [found, setFound] = useState({ key: "", url: "" });
	useEffect(() => {
		if (read === undefined || key === "") return;
		let over = false;
		void overlap((ctx) => read.previewUrl({ key }, ctx)).then((result) => {
			if (!over && result.kind === "done") setFound({ key, url: result.value });
		});
		return () => {
			over = true;
		};
	}, [read, key, overlap]);
	return key === "" ? "" : found.url;
}
