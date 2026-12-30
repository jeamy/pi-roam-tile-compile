// The shapes of a run's protocol: its errors and warnings by kind, its course, and why it ended without a result.
import { arr, bool, int, nul, num, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

const MaybeNumber = union([num(), nul()]);
const Ref = obj({ id: str(), dir: str() });

/** Where an ending's reason is from, in the order they count. */
export const ReasonSource = oneOf(
	"runEnd",
	"resumeEnd",
	"phaseEnd",
	"errorEvent",
	"job",
	"stopEvent",
	"status",
	"none",
);
export type ReasonSource = Static<typeof ReasonSource>;

/** What was looked at and told no reason: nothing there (`No…`), or it could not be read (`…Unread`). */
export const Silent = oneOf(
	"logNoEnd",
	"logUnread",
	"jobNone",
	/** Its last job is of an earlier attempt: the log went on after it. */
	"jobOld",
	"jobUnread",
	"stopNone",
	/** The run went on after each stop, or had ended before. */
	"stopOld",
	"stopUnread",
	"statusNone",
	"statusUnread",
);
export type Silent = Static<typeof Silent>;

/** How a run ended that has no success to tell. */
export const Ending = obj({
	run: Ref,
	/**
	 * `vanished`: its process ended without an end in the log, as its job tells. `unseen`: the backend finds no process
	 * of it, which may run where the backend doesn't look.
	 */
	kind: oneOf("stopped", "failed", "vanished", "unseen", "unknown"),
	/** Whether it is a resume that ended so. */
	resumed: bool(),
	/** ISO, `""` when nothing tells it. With `atLast` it is only the log's last entry: the end came later. */
	at: str(),
	atLast: bool(),
	/** The phase it was in, or with `between` the last one before it. */
	phase: str(),
	between: bool(),
	/** The phase's last progress, null when it told none. */
	progress: MaybeNumber,
	/** The backend's or runner's own words, `""` when there are none. */
	reason: str(),
	source: ReasonSource,
	/** When a stop was asked for, `""` when none is known. */
	stopAt: str(),
	exitCode: MaybeNumber,
	/**
	 * The end of the process's stderr, or with `head` the end of the beginning: the backend kept no more. `start`: its
	 * first characters, which are all the backend tells. Never a reason: it often starts with harmless lines.
	 */
	stderr: str(),
	stderrPart: oneOf("whole", "end", "head", "start"),
	/** The log's last entry. */
	last: union([obj({ at: str(), type: str(), phase: str() }), nul()]),
	silent: arr(Silent),
});
export type Ending = Static<typeof Ending>;

/** A single error or warning. `raw`: what `rawEvent` answers its event by. */
export const Case = obj({ raw: str(), at: str(), phase: str(), text: str() });
export type Case = Static<typeof Case>;

/** Messages of one kind, the first in full. `cases`: the last ones of `count`. */
export const Group = obj({ key: str(), title: str(), count: int(), cases: arr(Case) });
export type Group = Static<typeof Group>;

/** A step of the run's course: a phase from its start to its end, or something that happened at one time. */
export const Step = obj({
	/** The same while the step goes on. */
	id: str(),
	raw: str(),
	kind: oneOf("start", "resume", "stop", "phase", "end", "exit", "other"),
	at: str(),
	end: str(),
	phase: str(),
	status: str(),
	seconds: MaybeNumber,
	progress: MaybeNumber,
	/** What the phase's last progress was at. */
	substep: str(),
	text: str(),
});
export type Step = Static<typeof Step>;

export const Protocol = obj({
	run: Ref,
	errors: arr(Group),
	warnings: arr(Group),
	errorCount: int(),
	warningCount: int(),
	steps: arr(Step),
	/** The log is longer than what is read: its beginning is missing, also in the counts. */
	cut: bool(),
	ending: union([Ending, nul()]),
});
export type Protocol = Static<typeof Protocol>;
