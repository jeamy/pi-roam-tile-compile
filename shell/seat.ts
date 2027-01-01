// The seam, for who works the live editor. In a Pi the plugin's server does for everyone at the table, and there is
// nobody else. Where each page has an editor of its own, one of them works at a time and the others show it.
import type { Self, Watchable } from "@earendil-works/pi-roam/v1";

export type Seat = {
	/** Who works, and the name of the device that is on, `""` when nobody does. */
	readonly value: Watchable<{ page: string; device: string }>;
	readonly isMine: () => boolean;
	readonly take: () => Promise<unknown>;
	/** Has the stored values read anew: news of them may still be on its way. Rejects while nobody answers. */
	readonly renew: () => Promise<void>;
};

export const editorSeat = (_self: Self): Seat | undefined => undefined;
