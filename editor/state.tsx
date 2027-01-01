// What the editor's tile and its large view share: the state everyone sees, the ways to change it, and its pictures.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Monitor } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { useAction } from "../shell/page.ts";
import type { Arranger, Reading } from "../table-view.tsx";
import type { Done, Editor, Order, Step } from "./model.ts";
import { useEditorWords } from "./words.ts";

export type EditorProps = {
	readonly editor: Editor;
	readonly monitor: Monitor | null;
	readonly read: Reading | undefined;
	readonly arrange: Arranger | undefined;
};

/** Whether the shown run is the editor's, or the one it would begin with, and is computed now. */
export const computesOwn = ({ run }: Editor, monitor: Monitor | null): boolean =>
	monitor?.state === "live" && (run === null || (monitor.run.id === run.id && monitor.run.dir === run.dir));

export type Asked = { readonly order: Order; readonly done: Done };
export type Orders = {
	/** Sends an order, one at a time; undefined while another of this page is out or it was refused. */
	readonly give: (order: Order) => Promise<Done | undefined>;
	readonly pending: boolean;
	/** What to say of the last one, `""` when nothing. */
	readonly said: string;
	/** An order to begin a session that waits for a word: how much memory it takes, and beside what. */
	readonly asked: Asked | undefined;
	readonly dismiss: () => void;
};

/**
 * The ways to change the picture; undefined for who may not reach the backend's files, and while it is edited on another
 * device (`Elsewhere`).
 */
export function useOrders(arrange: Arranger | undefined, elsewhere: string | null = null): Orders | undefined {
	const { machine } = useDesk();
	const e = useEditorWords();
	const { run, pending, error } = useAction(arrange);
	const [moved, setMoved] = useState(false);
	const [asked, setAsked] = useState<Asked>();
	return useMemo(() => {
		if (arrange === undefined || !machine || elsewhere !== null) return undefined;
		return {
			pending,
			asked,
			dismiss: () => setAsked(undefined),
			said: error ?? (moved ? e("moved") : ""),
			give: async (order) => {
				setMoved(false);
				setAsked(undefined);
				const result = await run((ctx) => arrange.editorOrder({ order }, ctx));
				if (result.kind !== "done") return undefined;
				if (result.value.kind === "moved") setMoved(true);
				if (
					result.value.kind === "ask" &&
					result.value.choice === null &&
					"sure" in order &&
					order.kind !== "export"
				)
					setAsked({ order: { ...order, sure: true }, done: result.value });
				if (result.value.kind === "ask" && result.value.choice !== null)
					setAsked({ order: order as Asked["order"], done: result.value });
				return result.value;
			},
		};
	}, [arrange, machine, elsewhere, run, pending, error, moved, asked, e]);
}

/** The address of the server's picture `key`, `""` until it is there. `edge`: how large it is seen, 0 for all of it. */
export function usePicture(read: Reading | undefined, key: string, edge = 0): string {
	const { overlap } = useAction(read);
	const [found, setFound] = useState({ key: "", url: "" });
	useEffect(() => {
		if (read === undefined || key === "") return;
		let over = false;
		void overlap((ctx) => read.editorPicture({ key, ...(edge === 0 ? {} : { edge }) }, ctx)).then((result) => {
			if (!over && result.kind === "done") setFound({ key, url: result.value });
		});
		return () => {
			over = true;
		};
	}, [read, key, edge, overlap]);
	return found.key === key ? found.url : "";
}

export type Look = {
	readonly url: string;
	/** Why the backend refuses the step. */
	readonly words: string;
	readonly pending: boolean;
};
const NO_LOOK: Look = { url: "", words: "", pending: false };
/** How long a value has to rest before the backend is asked. */
const REST_MS = 120;

/** Whether two asks are of the same picture and command. */
function isAlike(a: string, b: string): boolean {
	const of = (ask: string) => (ask === "" ? [] : (JSON.parse(ask) as [string, string, string]).slice(0, 2).join(" "));
	return of(a) === of(b);
}

/**
 * What `step` would make of the picture `seen`. One ask at a time: values set meanwhile become one more with the last of
 * them, and an answer to older ones isn't shown.
 */
export function useLook(arrange: Arranger | undefined, seen: string, step: Step | undefined, edge = 0): Look {
	const { overlap } = useAction(arrange);
	const [look, setLook] = useState<Look & { readonly of: string }>({ ...NO_LOOK, of: "" });
	const wanted = step === undefined || seen === "" ? "" : JSON.stringify([seen, step.type, step.params]);
	const latest = useRef("");
	const asking = useRef(false);
	const size = useRef(edge);
	useEffect(() => {
		size.current = edge;
	});
	useEffect(() => {
		latest.current = wanted;
		if (arrange === undefined || wanted === "") return;
		const ask = async () => {
			if (asking.current) return;
			asking.current = true;
			try {
				let asked = "";
				while (latest.current !== asked && latest.current !== "") {
					asked = latest.current;
					const [seen, type, params] = JSON.parse(asked) as [string, string, string];
					const sized = size.current === 0 ? {} : { edge: size.current };
					const args = { seen, step: { type, params }, ...sized };
					const result = await overlap((ctx) => arrange.editorPreview(args, ctx));
					if (latest.current !== asked) continue;
					const { url, words } = result.kind === "done" ? result.value : { url: "", words: result.error };
					setLook({ url, words, pending: false, of: asked });
				}
			} finally {
				asking.current = false;
			}
		};
		const timer = setTimeout(() => void ask(), REST_MS);
		return () => clearTimeout(timer);
	}, [arrange, wanted, overlap]);
	useEffect(
		() => () => {
			latest.current = "";
		},
		[],
	);
	if (wanted === "") return NO_LOOK;
	// The last look at the same command stays until the next one is there: a slider being drawn doesn't flicker.
	return look.of === wanted ? look : { url: isAlike(look.of, wanted) ? look.url : "", words: "", pending: true };
}
