// Where cards that act on runs or on a picture are to be joined with what the plugin does itself.
//
// The backend could carry such a card out alone, with `POST /api/ki/karten/<id>/anwenden`. The table doesn't let it: a
// start, a resume, a stop and an export have a look before them here, which names what they cost and overwrite, and a
// send that is written down before it goes. A card only fills that look in; whoever confirms it there has it carried out
// by the plugin's own way, and the card is dismissed, so that nothing is done twice.
//
// To join one, give `AiProvider` an entry for its tool:
//
//     acts={{ tc_lauf_fortsetzen: { open: (card, done) => openResume({ from: argOf(card, "ab_phase"), onSent: done }) } }}
//
// `open` shows the plugin's own look for the card's arguments. It calls `done` once what it stands for was sent, never
// before. A tool without an entry is shown as one that can't be carried out here, with Dismiss alone.
import type { Card } from "./model.ts";

export const ACTING_TOOLS = ["tc_lauf_starten", "tc_lauf_fortsetzen", "tc_lauf_stoppen", "tc_live_editor"] as const;
export type ActingTool = (typeof ACTING_TOOLS)[number];

export type CardAct = {
	/** Shows the look for `card`; `done` dismisses the card in the backend. */
	readonly open: (card: Card, done: () => void) => void;
	/** Why it can't be opened now, in words for the person; undefined when it can. */
	readonly blocked?: (card: Card) => string | undefined;
};
export type CardActs = { readonly [T in ActingTool]?: CardAct };

/** A card's argument as text, `""` without it. */
export const argOf = ({ args }: Card, name: string): string => args.find((one) => one.name === name)?.value ?? "";

export const actOf = (acts: CardActs, tool: string): CardAct | undefined =>
	ACTING_TOOLS.some((one) => one === tool) ? acts[tool as ActingTool] : undefined;
