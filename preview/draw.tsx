// Drawing on the background's preview: exclusion areas and own sample points, by mouse, finger and keys. What is drawn is
// a value tried like every other one: it goes into the preview, and from there into the draft and the resume.
import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { LONGEST } from "../config/values.ts";
import { useMessages } from "../shell/page.ts";
import { useWords } from "../words.ts";
import styles from "./draw.module.css";
import { drawMessages } from "./draw-messages.ts";
import {
	AREAS,
	areasOf,
	coveredOf,
	type Drawn,
	type Item,
	isInside,
	itemsOf,
	LEAST_CORNERS,
	moved,
	nearestOf,
	PLACES,
	placesOf,
	removed,
	type Spot,
	spotAt,
	spotIn,
	writtenOf,
} from "./drawing.ts";

const TOOLS = ["look", "area", "place"] as const;
type Tool = (typeof TOOLS)[number];
/** How far from its middle a point is taken hold of, in the screen's pixels: 44 across, as a finger needs it. */
const REACH = 22;
/** Less is a hand that isn't still, no dragging. */
const STILL = 6;
const STEP = 0.005;
const LEAP = 0.05;
const MOST_BACK = 100;

export type Drawing = {
	readonly tool: Tool;
	readonly setTool: (tool: Tool) => void;
	readonly drawn: Drawn;
	readonly picked: Item | undefined;
	readonly pick: (item: Item | undefined) => void;
	/** `by`: changes of the same name in a row are one step back. */
	readonly change: (next: Drawn, by?: string) => void;
	readonly undo: (() => void) | undefined;
	readonly close: (() => void) | undefined;
	readonly isFull: boolean;
	/** Whether the person may draw. */
	readonly may: boolean;
};

/** The lists as they were written, and the open area's corners. */
type Before = {
	readonly lists: Readonly<Record<string, string>>;
	readonly open: Drawn["open"];
	readonly by: string;
};

/** `areas` and `places`: the lists as JSON; `edit` takes other ones, undefined for who may only look. */
export function useDrawing(props: {
	readonly areas: string | undefined;
	readonly places: string | undefined;
	readonly edit: ((changes: Record<string, string>) => unknown) | undefined;
}): Drawing {
	const { areas, places, edit } = props;
	const [tool, setTool] = useState<Tool>("look");
	const [open, setOpen] = useState<Drawn["open"]>([]);
	const [picked, pick] = useState<Item>();
	const [past, setPast] = useState<readonly Before[]>([]);
	const [isFull, setFull] = useState(false);
	const drawn = useMemo(() => ({ areas: areasOf(areas), places: placesOf(places), open }), [areas, places, open]);

	/** What the lists are in the config now, as they are written there. */
	const lists: Readonly<Record<string, string>> = { [AREAS]: areas ?? "[]", [PLACES]: places ?? "[]" };
	const show = (next: Readonly<Record<string, string>> | undefined, corners: Drawn["open"]): boolean => {
		setFull(next === undefined);
		if (next === undefined) return false;
		if (Object.keys(next).length > 0) edit?.(next);
		setOpen(corners);
		return true;
	};
	const change = (next: Drawn, by = "") => {
		const changes: Record<string, string> = {};
		for (const [path, from, to] of [
			[AREAS, drawn.areas, next.areas],
			[PLACES, drawn.places, next.places],
		] as const) {
			// A list nothing was done to stays as it is written, also in the config's other way to write a place.
			if (JSON.stringify(from) === JSON.stringify(to)) continue;
			const json = writtenOf(to);
			if (json === undefined) return void show(undefined, open);
			changes[path] = json;
		}
		show(changes, next.open);
		if (by === "" || past.at(-1)?.by !== by) setPast([...past.slice(1 - MOST_BACK), { lists, open, by }]);
	};
	const undo = () => {
		const before = past.at(-1)!;
		const changes = Object.entries(before.lists).filter(([path, json]) => lists[path] !== json);
		const fits = changes.every(([, json]) => json.length <= LONGEST);
		if (!show(fits ? Object.fromEntries(changes) : undefined, before.open)) return;
		setPast(past.slice(0, -1));
		pick(undefined);
	};
	const close = () => {
		change({ ...drawn, areas: [...drawn.areas, open], open: [] });
		pick(undefined);
	};
	return {
		...{ tool: edit === undefined ? "look" : tool, drawn, pick, change, isFull, may: edit !== undefined },
		setTool: (next) => {
			setTool(next);
			pick(undefined);
			setFull(false);
		},
		picked: picked !== undefined && isThere(drawn, picked) ? picked : undefined,
		undo: past.length > 0 ? undo : undefined,
		close: open.length >= LEAST_CORNERS ? close : undefined,
	};
}

/** Someone else may have taken the value back meanwhile. */
const isThere = (drawn: Drawn, item: Item) =>
	item.kind === "corner" && item.corner === -1
		? drawn.areas[item.area] !== undefined
		: spotIn(drawn, item) !== undefined;

type Held = {
	readonly pointer: number;
	readonly item: Item;
	readonly from: Spot;
	readonly x: number;
	readonly y: number;
	readonly to: Spot | undefined;
};

/** Over the picture, in its own pixels; `pixel`: how many of them one of the screen's is. */
export function DrawLayer(props: {
	readonly drawing: Drawing;
	readonly width: number;
	readonly height: number;
	readonly pixel: number;
}) {
	const { drawing, width, height, pixel } = props;
	const { tool, drawn, picked, pick, change, close, undo } = drawing;
	const { t: d } = useMessages(drawMessages);
	const layer = useRef<SVGSVGElement>(null);
	const held = useRef<Held>(undefined);
	/** Where what is dragged is now: it becomes a value as it is let go. */
	const [pulled, setPulled] = useState<{ readonly item: Item; readonly spot: Spot }>();
	/** A press that may become a tap, and the fingers that are down without holding anything. */
	const tap = useRef<{ readonly pointer: number; readonly x: number; readonly y: number }>(undefined);
	const down = useRef(new Set<number>());
	/** The cross that keys move, shown once one did. */
	const [cross, setCross] = useState<Spot>();
	const shown = pulled === undefined ? drawn : moved(drawn, pulled.item, pulled.spot);

	const spotUnder = (x: number, y: number): Spot => {
		const box = layer.current!.getBoundingClientRect();
		return [(x - box.left) / box.width, (y - box.top) / box.height];
	};
	const nearest = (spot: Spot) =>
		tool === "look" ? undefined : nearestOf(itemsOf(drawn, tool), spot, { width, height }, REACH * pixel);
	/** What a press on `item` does without dragging it. */
	const pressed = (item: Item) => {
		if (item.kind === "corner" && item.area === -1 && item.corner === 0 && close !== undefined) close();
		else pick(item);
	};
	/** A press where nothing can be taken hold of. */
	const placed = ([x, y]: Spot) => {
		if (x < 0 || x > 1 || y < 0 || y > 1) return;
		const spot = spotAt(x, y);
		if (tool === "place") change({ ...drawn, places: [...drawn.places, spot] });
		if (tool !== "area") return;
		const area = drawn.open.length > 0 ? -1 : drawn.areas.findLastIndex((one) => isInside(spot, one));
		if (area !== -1) return pick({ kind: "corner", area, corner: -1 });
		pick(undefined);
		change({ ...drawn, open: [...drawn.open, spot] });
	};

	const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
		if (event.button !== 0) return;
		setCross(undefined);
		const { pointerId: pointer, clientX: x, clientY: y } = event;
		// Another finger beside the one that drags a point moves nothing.
		if (held.current !== undefined) return event.stopPropagation();
		const found = down.current.size === 0 ? nearest(spotUnder(x, y)) : undefined;
		if (found === undefined) {
			// The picture below may take it to be moved by, or a second finger to zoom it.
			down.current.add(pointer);
			tap.current = down.current.size === 1 ? { pointer, x, y } : undefined;
			return;
		}
		event.stopPropagation();
		event.currentTarget.setPointerCapture(pointer);
		held.current = { pointer, item: found.item, from: found.spot, x, y, to: undefined };
	};
	const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
		const now = held.current;
		if (now?.pointer !== event.pointerId) return;
		event.stopPropagation();
		if (now.to === undefined && Math.hypot(event.clientX - now.x, event.clientY - now.y) < STILL) return;
		// It doesn't jump to the pointer that took it beside its middle.
		const [start, here] = [spotUnder(now.x, now.y), spotUnder(event.clientX, event.clientY)];
		const spot = spotAt(now.from[0] + here[0] - start[0], now.from[1] + here[1] - start[1]);
		held.current = { ...now, to: spot };
		setPulled({ item: now.item, spot });
	};
	const letGo = (event: PointerEvent<SVGSVGElement>) => {
		const now = held.current;
		if (now?.pointer !== event.pointerId) return;
		held.current = undefined;
		setPulled(undefined);
		// Taken away by the browser: it stays where it was.
		if (event.type !== "pointerup") return;
		if (now.to === undefined) return pressed(now.item);
		pick(now.item);
		change(moved(drawn, now.item, now.to));
	};

	// The picture below catches the pointer, so how a press ends is heard of at the window.
	const onWindow = useEffectEvent((event: globalThis.PointerEvent) => {
		const now = tap.current;
		if (event.type === "pointerdown") {
			if (now !== undefined && now.pointer !== event.pointerId) tap.current = undefined;
			return;
		}
		const isIt = now?.pointer === event.pointerId;
		if (event.type === "pointermove") {
			if (isIt && Math.hypot(event.clientX - now.x, event.clientY - now.y) >= STILL) tap.current = undefined;
			return;
		}
		down.current.delete(event.pointerId);
		if (!isIt) return;
		tap.current = undefined;
		if (event.type === "pointerup") placed(spotUnder(now.x, now.y));
	});
	useEffect(() => {
		const listen = (event: globalThis.PointerEvent) => onWindow(event);
		const types = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
		for (const type of types) window.addEventListener(type, listen, true);
		return () => {
			for (const type of types) window.removeEventListener(type, listen, true);
		};
	}, []);
	useLayoutEffect(() => {
		if (tool !== "look") return;
		down.current.clear();
		tap.current = undefined;
	}, [tool]);

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.altKey) return;
		const by = event.shiftKey ? LEAP : STEP;
		const way = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[event.key];
		const at = picked && spotIn(drawn, picked);
		if (event.ctrlKey || event.metaKey) {
			if (event.key !== "z" || undo === undefined) return;
			undo();
		} else if (way !== undefined) {
			const from = at ?? cross ?? [0.5, 0.5];
			const to = spotAt(from[0] + way[0]!, from[1] + way[1]!);
			if (picked !== undefined && at !== undefined) change(moved(drawn, picked, to), JSON.stringify(picked));
			else setCross(to);
		} else if (event.key === "Enter" || event.key === " ") {
			const spot = cross ?? [0.5, 0.5];
			setCross(spot);
			const found = nearest(spot);
			if (found === undefined) placed(spot);
			else pressed(found.item);
		} else if ((event.key === "Delete" || event.key === "Backspace") && picked !== undefined) {
			change(removed(drawn, picked));
			pick(undefined);
		} else if (event.key === "Escape" && picked !== undefined) {
			setCross(at ?? cross);
			pick(undefined);
		} else return;
		event.preventDefault();
		event.stopPropagation();
	};

	const lineOf = (area: readonly Spot[]) => area.map(([x, y]) => `${x * width} ${y * height}`).join("L");
	const isPicked = (item: Item) => JSON.stringify(item) === JSON.stringify(picked);
	const places = itemsOf(shown, "place");
	const corners = tool === "area" ? itemsOf(shown, "area") : [];
	return (
		// biome-ignore lint/a11y/noSvgWithoutTitle: it has a label; a title would show over the picture under the mouse
		<svg
			aria-label={d("layer")}
			className={styles.layer}
			data-draw-layer={tool}
			ref={layer}
			style={{ "--pixel": pixel } as CSSProperties}
			viewBox={`0 0 ${width} ${height}`}
			{...(tool === "look"
				? { role: "img" }
				: {
						...{ "aria-description": d("keys"), role: "application", tabIndex: 0 },
						...{ onKeyDown, onPointerDown, onPointerMove },
						...{ onPointerUp: letGo, onPointerCancel: letGo, onLostPointerCapture: letGo },
					})}
		>
			<rect className={styles.ground} height={height} width={width} />
			{shown.areas.map((area, at) => (
				<path
					className={styles.area}
					d={`M${lineOf(area)}Z`}
					data-area={at}
					data-picked={picked?.kind === "corner" && picked.area === at ? "" : undefined}
					fillRule="evenodd"
					// biome-ignore lint/suspicious/noArrayIndexKey: an area has no other name than its place in the list
					key={at}
				/>
			))}
			{shown.open.length > 0 && <path className={styles.open} d={`M${lineOf(shown.open)}`} data-open-area="" />}
			{corners.map(({ spot: [x, y], item }) => (
				<circle
					className={styles.corner}
					cx={x * width}
					cy={y * height}
					data-corner=""
					data-first={item.kind === "corner" && item.area === -1 && item.corner === 0 ? "" : undefined}
					data-picked={isPicked(item) ? "" : undefined}
					key={JSON.stringify(item)}
					r={(isPicked(item) ? 9 : 6) * pixel}
				/>
			))}
			{places.map(({ spot: [x, y], item }) => {
				const [cx, cy, r] = [x * width, y * height, (isPicked(item) ? 10 : 7) * pixel];
				return (
					<g
						className={styles.place}
						data-picked={isPicked(item) ? "" : undefined}
						data-place=""
						key={JSON.stringify(item)}
					>
						<circle cx={cx} cy={cy} r={r} />
						<path d={`M${cx - r} ${cy}H${cx + r}M${cx} ${cy - r}V${cy + r}`} />
					</g>
				);
			})}
			{tool !== "look" && picked === undefined && cross !== undefined && (
				<path
					className={styles.cross}
					d={`M${cross[0] * width - 14 * pixel} ${cross[1] * height}h${28 * pixel}M${cross[0] * width} ${cross[1] * height - 14 * pixel}v${28 * pixel}`}
					data-cross=""
				/>
			)}
		</svg>
	);
}

/** The tools beside the picture: what a press on it does, steps back, and what deletes. */
export function DrawTools({ drawing }: { readonly drawing: Drawing }) {
	const { tool, setTool, drawn, picked, pick, change, undo, close, isFull, may } = drawing;
	const { t: d } = useMessages(drawMessages);
	const t = useWords();
	const { areas, places, open } = drawn;
	const covered = coveredOf(drawn);
	const share = (value: number) => `${t("number", value * 100, 1)} %`;
	const remove = (item: Item | undefined) => () => {
		if (item === undefined) return;
		change(removed(drawn, item));
		pick(undefined);
	};
	const corner = picked?.kind === "corner" ? picked : undefined;
	const area = corner === undefined || corner.area === -1 ? undefined : corner;
	const isCorner = corner !== undefined && corner.corner !== -1;
	const isSpare = area === undefined || (areas[area.area]?.length ?? 0) > LEAST_CORNERS;
	const state = () => {
		const at = picked && spotIn(drawn, picked);
		if (picked?.kind === "place" && at)
			return d("placeAt", picked.place + 1, places.length, share(at[0]), share(at[1]));
		if (corner !== undefined && at) {
			const of = corner.area === -1 ? open : areas[corner.area]!;
			return d("cornerAt", corner.corner + 1, of.length, share(at[0]), share(at[1]));
		}
		if (area !== undefined) return d("areaPicked", area.area + 1, areas.length);
		if (open.length > 0) return d("hintOpen", open.length);
		return tool === "area" ? d("hintArea") : tool === "place" ? d("hintPlace") : d("effect");
	};
	const button = (name: "undo" | "close" | "deleteCorner" | "deleteArea" | "deletePlace", act?: () => void) => (
		<Button data-draw={name} disabled={act === undefined} hierarchy="secondary" onClick={() => act?.()}>
			{d(name)}
		</Button>
	);
	if (!may) return areas.length + places.length > 0 ? <p>{d("drawn", areas.length, places.length)}</p> : null;
	return (
		<section aria-label={d("tools")} className={styles.tools} data-draw-tools="">
			<SegmentedControl.Root
				aria-label={d("tools")}
				className={styles.kinds}
				onValueChange={([next]) => next !== undefined && setTool(next as Tool)}
				value={[tool]}
			>
				{TOOLS.map((one) => (
					<SegmentedControl.Item data-draw-tool={one} key={one} value={one}>
						{d(one)}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			{tool !== "look" && (
				<div className={styles.acts}>
					{button("undo", undo)}
					{tool === "area" && (
						<>
							{button("close", close)}
							{button("deleteCorner", isCorner && isSpare ? remove(picked) : undefined)}
							{button("deleteArea", area && remove({ ...area, corner: -1 }))}
						</>
					)}
					{tool === "place" && button("deletePlace", picked?.kind === "place" ? remove(picked) : undefined)}
					<Button
						data-draw="all"
						disabled={tool === "area" ? areas.length + open.length === 0 : places.length === 0}
						hierarchy="tertiary"
						onClick={() => {
							change({ ...drawn, ...(tool === "area" ? { areas: [], open: [] } : { places: [] }) });
							pick(undefined);
						}}
					>
						{d(tool === "area" ? "deleteAreas" : "deletePlaces")}
					</Button>
				</div>
			)}
			<p aria-live="polite" data-draw-state="">
				{state()}
			</p>
			<p className={styles.quiet} data-drawn="">
				{d("drawn", areas.length, places.length)}
			</p>
			{covered > 0 && (
				<p className={styles.warning} data-covered="">
					{d("covered", covered)}
				</p>
			)}
			{isFull && (
				<p className={styles.warning} data-full="" role="alert">
					{d("full")}
				</p>
			)}
		</section>
	);
}
