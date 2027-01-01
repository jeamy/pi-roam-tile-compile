// Fingers on the canvas: one pans, two zoom around their middle, a tap opens, a tile held by its head is moved. The
// listeners are the canvas's own, not React's: React would hand on what happens in a sheet that a tile opened, and taken
// for a pan a press there would never reach its button. A mouse isn't heard here (`stage.tsx`).
import type { TileName } from "../contract.ts";
import { type Camera, zoomed } from "./geometry.ts";

type Spot = { readonly x: number; readonly y: number };

/** What fingers do to the canvas. */
export type Touched = {
	readonly camera: () => Camera;
	/** Draws the view at `camera`, many times while fingers move. */
	readonly look: (camera: Camera) => void;
	/** The fingers let go of the view. */
	readonly rest: () => void;
	readonly isFar: () => boolean;
	/** Whether tiles may be moved, and whether they are at once, without being held first. */
	readonly moves: () => "no" | "held" | "at once";
	/** `tile` is moved by so much from where it was, in the canvas's pixels. */
	readonly carry: (tile: TileName, by: Spot) => void;
	readonly drop: (tile: TileName, isMeant: boolean) => void;
	readonly tapTile: (tile: TileName) => void;
	/** Two taps where no tile is. */
	readonly tapTwice: () => void;
};

/** So far, in pixels, a finger may slip and still press. */
const SLIPS = 9;
const HELD_MS = 400;
const TWICE_MS = 350;

/** Listens to fingers on `stage` until what it returns is called. */
export function listenToFingers(stage: HTMLElement, touched: Touched): () => void {
	const fingers = new Map<number, Spot>();
	let doing: "" | "press" | "pan" | "pinch" | "carry" | "theirs" = "";
	let from: { at: Spot; camera: Camera; tile: TileName | undefined; isGrip: boolean; target: Element };
	let pinch = { apart: 1, x: 0, y: 0 };
	let holding: ReturnType<typeof setTimeout> | undefined;
	/** The click that ends what was no tap is nobody's. */
	let isTap = false;
	let tapped: (Spot & { readonly time: number }) | undefined;

	const spotOf = ({ clientX, clientY }: { readonly clientX: number; readonly clientY: number }): Spot => {
		const { left, top } = stage.getBoundingClientRect();
		return { x: clientX - left, y: clientY - top };
	};
	const two = () => {
		const [a, b] = [...fingers.values()] as [Spot, Spot];
		return { apart: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
	};
	/** Takes the fingers from what is under them, which may be gone before they are. */
	const take = () => {
		for (const id of fingers.keys()) {
			try {
				stage.setPointerCapture(id);
			} catch {
				// Lifted meanwhile.
			}
		}
	};
	const carry = () => {
		doing = "carry";
		isTap = false;
		take();
		stage.querySelector(`[data-tile="${from.tile}"]`)?.setAttribute("data-lifted", "");
	};
	const letGo = (isMeant: boolean) => {
		clearTimeout(holding);
		if (doing === "carry") {
			stage.querySelector("[data-lifted]")?.removeAttribute("data-lifted");
			touched.drop(from.tile!, isMeant);
		}
	};

	const onDown = (event: PointerEvent) => {
		const target = event.target as Element;
		if (event.pointerType === "mouse" || event.button > 0 || target.closest("[data-told]") !== null) return;
		// Fingers the browser took for itself and never gave back.
		if (event.isPrimary) fingers.clear();
		const at = spotOf(event);
		fingers.set(event.pointerId, at);
		if (fingers.size > 2) return;
		if (fingers.size === 2) {
			if (doing === "theirs" && ownerOf(from.target, stage) === "own") return;
			letGo(false);
			[doing, isTap, pinch] = ["pinch", false, two()];
			take();
			return;
		}
		const element = target.closest<HTMLElement>("[data-tile]");
		const moves = touched.moves();
		const isHead = target.closest("[data-head]") !== null && target.closest("[data-still]") === null;
		const isGrip = element !== null && moves !== "no" && (isHead || touched.isFar() || moves === "at once");
		// Cast: a tile's element carries its name.
		const tile = element?.dataset.tile as TileName | undefined;
		from = { at, camera: touched.camera(), tile, isGrip, target };
		isTap = true;
		const isCarried = isGrip && moves === "at once";
		doing = isCarried || ownerOf(target, stage) === undefined ? "press" : "theirs";
		if (!isGrip || doing !== "press") return;
		holding = setTimeout(() => {
			carry();
			navigator.vibrate?.(12);
		}, HELD_MS);
	};

	const onMove = (event: PointerEvent) => {
		if (!fingers.has(event.pointerId)) return;
		const at = spotOf(event);
		fingers.set(event.pointerId, at);
		if (doing === "pinch") {
			if (fingers.size < 2) return;
			const now = two();
			const camera = touched.camera();
			const moved = { ...camera, x: camera.x + now.x - pinch.x, y: camera.y + now.y - pinch.y };
			touched.look(zoomed(moved, (moved.zoom * now.apart) / pinch.apart, now.x, now.y));
			pinch = now;
			return;
		}
		const by = { x: at.x - from.at.x, y: at.y - from.at.y };
		if (doing === "press") {
			if (Math.hypot(by.x, by.y) < SLIPS) return;
			clearTimeout(holding);
			if (from.isGrip && touched.moves() === "at once") carry();
			else {
				[doing, isTap] = ["pan", false];
				take();
			}
		}
		if (doing === "pan") touched.look({ ...from.camera, x: from.camera.x + by.x, y: from.camera.y + by.y });
		else if (doing === "carry") {
			const { zoom } = touched.camera();
			touched.carry(from.tile!, { x: by.x / zoom, y: by.y / zoom });
		}
	};

	const onEnd = (event: PointerEvent) => {
		if (!fingers.delete(event.pointerId)) return;
		if (event.type === "pointercancel") isTap = false;
		if (doing === "pinch" && fingers.size === 1) {
			// The finger that stays goes on panning.
			[doing, from] = ["pan", { ...from, at: [...fingers.values()][0]!, camera: touched.camera() }];
			return;
		}
		if (fingers.size > 0) return;
		letGo(event.type === "pointerup");
		if (doing === "pan" || doing === "pinch") touched.rest();
		doing = "";
	};

	const onClick = (event: MouseEvent) => {
		// Cast: a click is a pointer's event; by a key it has no kind.
		const { pointerType } = event as PointerEvent;
		if (event.detail === 0 || pointerType === "mouse" || pointerType === "") return;
		const mine = () => {
			event.stopPropagation();
			event.preventDefault();
		};
		if (!isTap) return mine();
		const target = event.target as Element;
		if (target.closest("[data-told], [data-wire]") !== null) return;
		const element = target.closest<HTMLElement>("[data-tile]");
		if (element !== null) {
			if (touched.moves() !== "at once" && isPressed(target, element)) return;
			mine();
			// Cast: a tile's element carries its name.
			return touched.tapTile(element.dataset.tile as TileName);
		}
		const at = { ...spotOf(event), time: event.timeStamp };
		const isSecond =
			tapped !== undefined &&
			at.time - tapped.time < TWICE_MS &&
			Math.hypot(at.x - tapped.x, at.y - tapped.y) < 4 * SLIPS;
		tapped = isSecond ? undefined : at;
		if (isSecond) touched.tapTwice();
	};

	// The browser scrolls a list in a tile by itself, which ends the pointer. Everything else is kept from it.
	const onTouch = (event: TouchEvent) => {
		const isMine = event.type === "touchstart" ? doing === "pinch" : doing !== "theirs" && doing !== "";
		if (isMine && event.cancelable) event.preventDefault();
	};
	const onMenu = (event: MouseEvent) => {
		// Holding a tile is moving it, not asking for a menu.
		if (doing === "carry" || (doing === "press" && from.isGrip)) event.preventDefault();
	};

	const over = new AbortController();
	const { signal } = over;
	stage.addEventListener("pointerdown", onDown, { signal });
	stage.addEventListener("pointermove", onMove, { signal });
	stage.addEventListener("pointerup", onEnd, { signal });
	stage.addEventListener("pointercancel", onEnd, { signal });
	stage.addEventListener("contextmenu", onMenu, { signal });
	stage.addEventListener("touchstart", onTouch, { signal, passive: false });
	stage.addEventListener("touchmove", onTouch, { signal, passive: false });
	stage.addEventListener("click", onClick, { signal, capture: true });
	return () => {
		clearTimeout(holding);
		over.abort();
	};
}

const ROLES = ["button", "switch", "checkbox", "radio", "tab", "link", "slider", "menuitem", "option", "combobox"];
const PRESSED = ["a, button, input, select, textarea, label, summary", ...ROLES.map((role) => `[role=${role}]`)].join();

/** Whether a tap on `target` is for something in the tile, not for the tile. */
function isPressed(target: Element, tile: Element): boolean {
	const on = target.closest(PRESSED);
	return on !== null && on !== tile && tile.contains(on) && on.closest("[data-grip]") === null;
}

/**
 * What in a tile a finger on `target` works by itself: a list that scrolls, or something that takes drags of its `own`,
 * such as a slider or a curve. Undefined: nothing, it is the canvas's.
 */
function ownerOf(target: Element, stage: Element): "list" | "own" | undefined {
	for (let at: Element | null = target; at !== null && at !== stage; at = at.parentElement) {
		if (at.matches("input[type=range], [role=slider]")) return "own";
		const { touchAction, overflowX, overflowY } = getComputedStyle(at);
		if (!/auto|manipulation/.test(touchAction)) return "own";
		const isHigher = /auto|scroll/.test(overflowY) && at.scrollHeight > at.clientHeight + 1;
		const isWider = /auto|scroll/.test(overflowX) && at.scrollWidth > at.clientWidth + 1;
		if (isHigher || isWider) return "list";
	}
	return undefined;
}
