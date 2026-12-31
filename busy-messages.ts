// Why a run counts as computed though nobody sees what computes it: told wherever something is held back by that.
type Unseen = "recent" | "someRun";

/** `what` as one of those reasons, undefined for any other. */
export const unseenOf = (what: string): Unseen | undefined =>
	what === "recent" || what === "someRun" ? what : undefined;

export const UNSEEN: Readonly<Record<"en" | "de", Readonly<Record<Unseen, string>>>> = {
	en: {
		recent:
			"The run's log has no end and still grew in the last minutes, but the backend sees no process. A container or another machine may be at it. If none is, the run is free about 10 minutes after its last entry.",
		someRun:
			"In the folder for runs a runner is at work that was started by hand, and the backend can't see on which run. This one is free once that runner has ended.",
	},
	de: {
		recent:
			"Das Protokoll des Laufs ist ohne Ende und wuchs in den letzten Minuten noch, das Backend sieht aber keinen Prozess. Möglicherweise ist ein Container oder ein anderer Rechner daran. Falls nicht, ist der Lauf etwa 10 Minuten nach dem letzten Eintrag frei.",
		someRun:
			"Im Ordner für Läufe arbeitet ein von Hand gestarteter Runner, und das Backend sieht nicht, an welchem Lauf. Dieser hier ist frei, sobald der Runner beendet ist.",
	},
};
