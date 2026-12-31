// The shapes of the previews of the background extraction and of the stretch: what was computed last, for everyone at the
// table, and what may be asked for.
import { arr, bool, int, map, nul, num, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

const MaybeNumber = union([num(), nul()]);
export const PreviewKind = oneOf("bge", "hms");
export type PreviewKind = Static<typeof PreviewKind>;
const Ref = obj({ id: str({ min: 1, max: 1024 }), dir: str({ min: 1, max: 4096 }) });

/** What the backend measured in a colour channel as it took the background off. */
export const Channel = obj({
	name: str(),
	samples: MaybeNumber,
	rms: MaybeNumber,
	/** Why the channel's model isn't used, `""` when it is. */
	rejected: str(),
	flatBefore: MaybeNumber,
	flatAfter: MaybeNumber,
	slopeBefore: MaybeNumber,
	slopeAfter: MaybeNumber,
});
export type Channel = Static<typeof Channel>;

export const Shown = obj({
	/** Another one for each computation. */
	id: str(),
	run: Ref,
	runName: str(),
	/** The run as it was then: a resume makes another result. */
	modified: str(),
	at: str(),
	/** How long the backend took for it. */
	seconds: num(),
	/** The values it was computed with, as JSON by the parameter's path. */
	values: map(str()),
	/** Keys of the pictures: `model` is the background's, `""` for the stretch. */
	before: str(),
	after: str(),
	model: str(),
	width: int(),
	height: int(),
	/** Whether the background was taken off at all, with why not in the backend's words. */
	applied: bool(),
	failure: str(),
	channels: arr(Channel),
	/** Where the background was sampled, as shares of the width and the height. */
	points: arr(obj({ x: num(), y: num() })),
	/** Other figures the backend tells, each value as JSON. */
	facts: arr(obj({ key: str(), value: str() })),
});
export type Shown = Static<typeof Shown>;

export const Previews = obj({
	bge: union([Shown, nul()]),
	hms: union([Shown, nul()]),
	/** What is computed now, `""` when nothing is. */
	busy: oneOf("", "bge", "hms"),
});
export type Previews = Static<typeof Previews>;
export const NO_PREVIEWS: Previews = { bge: null, hms: null, busy: "" };

export const RenderArgs = obj({
	kind: PreviewKind,
	run: Ref,
	/** The values to look at, as they are typed, by the parameter's path; the run's own for all others. */
	values: map(str({ max: 4000 })),
	/** Although a run is computed. */
	besideRun: bool(),
});
export type RenderArgs = Static<typeof RenderArgs>;

/**
 * How it went. `old`: a later one of the same table took its place before it began. `notShown`: the table shows another
 * run by now. `own`: the run itself is computed, and its files change. `beside`: another run is computed.
 */
export const Rendered = obj({
	kind: oneOf("done", "old", "notShown", "own", "beside", "refused", "away"),
	words: str(),
	id: str(),
});
export type Rendered = Static<typeof Rendered>;
