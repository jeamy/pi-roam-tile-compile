// The seam, for who works the live editor: the page that opened the picture or took it over last. The others show what it
// does, and may take the seat.
import type { Self, Watchable } from "@earendil-works/chord";
import type * as Pi from "../../shell/seat.ts";
import { backend } from "../backend.ts";
import { storedValue } from "../stored.ts";
import { uuidv7 } from "./objects.ts";

const SeatValue = storedValue("editor-seat", { version: 1, empty: { page: "", device: "" } });

const OWN = "tile-compile.page";
/** This page's own name, the same after a reload. */
function pageId(): string {
	try {
		const known = sessionStorage.getItem(OWN);
		if (known !== null) return known;
		const made = uuidv7();
		sessionStorage.setItem(OWN, made);
		return made;
	} catch {
		// Forbidden: then a reload is another page.
		return uuidv7();
	}
}
const page = pageId();

function seat(self: Self): Pi.Seat {
	const { value, update } = SeatValue.at(self);
	return {
		// Cast: a writable is what a derive reads, and its value is plain JSON.
		value: value as unknown as Watchable<{ page: string; device: string }>,
		isMine: () => value.value.page === page,
		take: () => update(() => ({ page, device: backend.device })),
		renew: () => backend.renew("table.editor", SeatValue.name),
	};
}
export const editorSeat = seat as unknown as typeof Pi.editorSeat;
