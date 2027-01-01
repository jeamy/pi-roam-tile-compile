// The browser's Back: it closes what lies on top before it leaves the view. Every change of the history waits for the one
// before, as the browser carries a step back out only later.

type Layer = { readonly back: () => void; gone: boolean };
const open: Layer[] = [];
let turn: Promise<void> = Promise.resolve();
/** Called once the step back that was asked for here is done. */
let arrived: (() => void) | undefined;
const inTurn = (act: () => void | Promise<void>) => {
	turn = turn.then(act, act);
};
const depthOf = (state: unknown): number =>
	typeof state === "object" && state !== null && "layer" in state && typeof state.layer === "number" ? state.layer : 0;

function stepBack(steps: number): Promise<void> {
	return new Promise((resolve) => {
		const late = setTimeout(() => arrived?.(), 1000);
		arrived = () => {
			clearTimeout(late);
			arrived = undefined;
			resolve();
		};
		history.go(-steps);
	});
}

export function followBack(): void {
	// An entry of a layer from before a reload is one of the view now.
	if (depthOf(history.state) > 0) history.replaceState(null, "");
	addEventListener("popstate", ({ state }) => {
		if (arrived !== undefined) return arrived();
		while (open.length > depthOf(state)) {
			const layer = open.pop()!;
			layer.gone = true;
			layer.back();
		}
	});
}

/** Puts an entry of its own on the history: Back calls `back`. What it answers takes the entry away again. */
export function addLayer(back: () => void): () => void {
	const layer: Layer = { back, gone: false };
	inTurn(() => {
		if (layer.gone) return;
		open.push(layer);
		history.pushState({ layer: open.length }, "");
	});
	return () => {
		layer.gone = true;
		inTurn(async () => {
			const at = open.indexOf(layer);
			if (at !== -1) await stepBack(open.splice(at).length);
		});
	};
}

/** Goes to the view at `hash`, and takes the entries of what lay on top away first. */
export function goTo(hash: string, { replace = false } = {}): void {
	inTurn(async () => {
		if (open.length > 0) await stepBack(open.splice(0).length);
		if (hash === location.hash || (hash === "#/" && location.hash === "")) return;
		if (replace) location.replace(hash);
		else location.hash = hash;
	});
}
