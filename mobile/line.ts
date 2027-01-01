// A line of names with more of them than there is room for: the open one comes to its middle, and an edge that has more
// behind it fades out.
import { type RefObject, useLayoutEffect, useRef } from "react";

/** Where each line stood last: opened anew with the next step, it moves on from there. */
const stood = new Map<string, number>();

/** Brings `item` to the middle of the line. */
function centre(line: HTMLElement, item: HTMLElement | null, behavior: ScrollBehavior): void {
	if (item === null) return;
	const [frame, box] = [line.getBoundingClientRect(), item.getBoundingClientRect()];
	line.scrollBy({ left: box.left + box.width / 2 - (frame.left + frame.width / 2), behavior });
}

/**
 * For the element that is scrolled sideways. `name`: which line it is; `find`: the selector of what is open in it. It
 * marks itself `data-before` and `data-after` while there is more on that side.
 */
export function useLine<T extends HTMLElement>(name: string, open: string, find: string): RefObject<T | null> {
	const line = useRef<T>(null);
	const found = useRef(find);
	// biome-ignore lint/correctness/useExhaustiveDependencies: with `open` another one is, whose element `find` may be the same for
	useLayoutEffect(() => {
		found.current = find;
		const element = line.current!;
		const before = stood.get(name);
		const isCalm = before === undefined || matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (before !== undefined) element.scrollLeft = before;
		centre(element, element.querySelector(find), isCalm ? "auto" : "smooth");
	}, [name, open, find]);
	useLayoutEffect(() => {
		const element = line.current!;
		const mark = () => {
			const { scrollLeft, scrollWidth, clientWidth } = element;
			stood.set(name, scrollLeft);
			element.toggleAttribute("data-before", scrollLeft > 2);
			element.toggleAttribute("data-after", scrollLeft < scrollWidth - clientWidth - 2);
		};
		let wide = element.clientWidth;
		const observer = new ResizeObserver(() => {
			// Held another way, there is other room for it.
			if (wide !== element.clientWidth) centre(element, element.querySelector(found.current), "auto");
			wide = element.clientWidth;
			mark();
		});
		mark();
		element.addEventListener("scroll", mark, { passive: true });
		observer.observe(element);
		return () => {
			element.removeEventListener("scroll", mark);
			observer.disconnect();
		};
	}, [name]);
	return line;
}
