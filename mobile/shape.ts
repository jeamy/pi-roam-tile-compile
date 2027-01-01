// What the table is drawn on: a phone, a tablet lying or standing, or a desktop; and what the page keeps of it on this
// device. The room an on-screen keyboard takes changes none of it.
import {
	createContext,
	type RefCallback,
	useCallback,
	useContext,
	useEffect,
	useState,
	useSyncExternalStore,
} from "react";

/** `side`: the table with the open step beside it. `sheet`: with the step as a sheet over its lower part. */
export type Shape = "phone" | "side" | "sheet" | "desktop";

/** Below this height a phone lies on its side. */
const LOW = 500;
/** From this width on a screen is a desktop's, also under a finger. */
const WIDE = 1400;
/** What the table and a step beside it need at least. */
const BESIDE = 820;

export type Room = {
	/** The page's own verdict: a window as narrow as a phone. */
	readonly narrow: boolean;
	/** Worked by a finger. */
	readonly touch: boolean;
	/** The window's width, and its height without a keyboard. */
	readonly wide: number;
	readonly high: number;
	/** The table's own width and height, 0 while nobody measured it. */
	readonly width: number;
	readonly height: number;
};

export const isLow = ({ touch, wide, high }: Pick<Room, "touch" | "wide" | "high">): boolean =>
	touch && high < LOW && wide > high;

export function shapeOf({ narrow, touch, wide, high, width, height }: Room): Shape {
	if (narrow || isLow({ touch, wide, high })) return "phone";
	if (!touch || wide >= WIDE) return "desktop";
	return width >= BESIDE && width > height ? "side" : "sheet";
}

const ShapeContext = createContext<Shape>("desktop");
export const ShapeProvider = ShapeContext.Provider;
/** Whether a step fills a phone's page: some of them are built another way there. */
export const useIsPhone = (): boolean => useContext(ShapeContext) === "phone";
/** Whether a step is worked by a finger. */
export const useIsTouched = (): boolean => useContext(ShapeContext) !== "desktop";

const COARSE = "(pointer: coarse)";
const onTouch = (changed: () => void) => {
	const query = matchMedia(COARSE);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
};
export const useTouch = (): boolean => useSyncExternalStore(onTouch, () => matchMedia(COARSE).matches);

/** More than a browser's address bar, less than any keyboard. */
const KEYBOARD = 150;

type Window = { readonly width: number; readonly high: number; readonly now: number; readonly covered: number };

/**
 * The window without and with an on-screen keyboard. `high`: its height without one; `covered`: how far one reaches over
 * the page, which didn't shrink for it.
 */
export function useWindow(): Window {
	const touch = useTouch();
	const [view, setView] = useState({ width: innerWidth, high: innerHeight, now: innerHeight, covered: 0 });
	useEffect(() => {
		// Older web views lack it.
		const visible = window.visualViewport ?? undefined;
		const look = () =>
			setView((before) => {
				// Zoomed in by two fingers it shows less of the page, and no keyboard did that.
				const now = visible === undefined ? innerHeight : visible.height * visible.scale;
				const width = innerWidth;
				const high = Math.max(before.width === width ? before.high : innerHeight, now);
				const over = innerHeight - now;
				const covered = touch && over > KEYBOARD ? Math.round(over) : 0;
				const same = before.width === width && before.high === high && before.now === now;
				return same && before.covered === covered ? before : { width, high, now, covered };
			});
		look();
		visible?.addEventListener("resize", look);
		window.addEventListener("resize", look);
		return () => {
			visible?.removeEventListener("resize", look);
			window.removeEventListener("resize", look);
		};
	}, [touch]);
	const { high, now } = view;
	useEffect(() => {
		// The keyboard came, or grew: what is typed in may lie under it, or under what stands at the step's edges.
		const field = document.activeElement;
		if (touch && high - now > KEYBOARD && field?.matches("input, textarea, select"))
			// What is searched for is found below the field.
			field.scrollIntoView({ block: field.matches("[type=search]") ? "start" : "center" });
	}, [touch, high, now]);
	return view;
}

export type Measured = {
	readonly ref: RefCallback<HTMLElement>;
	readonly shape: Shape;
	/** A phone lying on its side. */
	readonly low: boolean;
	readonly covered: number;
	readonly isTyping: boolean;
	/** The page leaves room beside the table already. */
	readonly isInset: boolean;
};

export function useShape(narrow: boolean): Measured {
	const touch = useTouch();
	const [size, setSize] = useState({ width: 0, height: 0 });
	const [isInset, setInset] = useState(false);
	const ref = useCallback((element: HTMLElement | null) => {
		if (element === null) return;
		const observer = new ResizeObserver(() => {
			const { clientWidth: width, clientHeight: height } = element;
			setInset(element.getBoundingClientRect().left > 4);
			setSize((before) => {
				// Lower at the same width: a keyboard, not another way to hold it.
				const isSame = before.width === width && height <= before.height;
				return isSame ? before : { width, height };
			});
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	const { width: wide, high, now, covered } = useWindow();
	return {
		...{ ref, covered, isInset, low: isLow({ touch, wide, high }) },
		shape: shapeOf({ narrow, touch, wide, high, ...size }),
		isTyping: touch && high - now > KEYBOARD,
	};
}

/** A choice of the person on this device, kept over a reload where the page may keep something. */
export function useKept<T>(name: string, read: (stored: unknown) => T): readonly [T, (next: T) => void] {
	const key = `tile-compile.${name}`;
	const [value, setValue] = useState<T>(() => {
		try {
			return read(JSON.parse(localStorage.getItem(key) ?? "null"));
		} catch {
			return read(null);
		}
	});
	const keep = useCallback(
		(next: T) => {
			setValue(next);
			try {
				localStorage.setItem(key, JSON.stringify(next));
			} catch {
				// Without a place to keep it, a reload forgets it.
			}
		},
		[key],
	);
	return [value, keep];
}
