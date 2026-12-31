// The shapes of the tools: what is set for them, what one would do before it is confirmed, and how the last of each went.
import { arr, bool, int, map, nul, num, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { Param } from "../config/catalog.ts";
import { ProgramChange } from "../programs.ts";

const MaybeNumber = union([num(), nul()]);
const FilePath = str({ max: 4096 });

/** What the tools can be told to do. Each is planned, confirmed by a person and sent once. */
export const OrderKind = oneOf(
	...(["install", "catalog", "solve", "saveSolved", "siril", "pcc", "savePcc", "scan", "stack"] as const),
);
export type OrderKind = Static<typeof OrderKind>;

export const CatalogId = oneOf("d05", "d20", "d50", "d80");
export type CatalogId = Static<typeof CatalogId>;

/** What is asked for; the files and values for it are those set in the form. */
export const Order = obj({
	kind: OrderKind,
	/** Of ASTAP's star catalogs, for `catalog` alone. */
	catalog: CatalogId,
	/** Where a picture is saved, `""` for all others. */
	target: FilePath,
	/** The job whose picture is saved, by when it was sent: the one that was shown. `""` for all others. */
	of: str({ max: 40 }),
	/** Goes on with a download that broke off. */
	again: bool(),
	/** Begins a download anew: what is there of it is thrown away. */
	restart: bool(),
});
export type Order = Static<typeof Order>;
export const orderOf = (kind: OrderKind, more: Partial<Order> = {}): Order => ({
	...{ kind, catalog: "d50", target: "", of: "", again: false, restart: false },
	...more,
});

/** What is set for the tools: everyone's at the table. */
export const ToolForm = obj({
	/** The picture to solve. */
	image: FilePath,
	/**
	 * ASTAP's folder with its program and catalogs, `""` for the backend's own. The backend runs what is called like ASTAP
	 * in it, so only an owner of the Pi sets it.
	 */
	dataDir: FilePath,
	/** ASTAP's program, `""` to have it looked for. The backend runs it, so only an owner of the Pi sets it. */
	program: FilePath,
	/** How far around the header's position is searched, in degrees; 180: everywhere. */
	radius: int(),
	/** The picture to calibrate, its solution, and what the result is called. */
	pccImage: FilePath,
	wcs: FilePath,
	output: FilePath,
	/** Values of the colour calibration other than the config's, as JSON by the parameter's path. */
	pcc: map(str()),
	/** The raw stack's values other than those the backend starts from, its folders among them. */
	stack: map(str()),
	/** Where its folder is made, `""` for the lights' output folder or the backend's own, and what it is called. */
	stackRuns: FilePath,
	stackName: str({ max: 200 }),
});
export type ToolForm = Static<typeof ToolForm>;
/** What an Editor sets. */
export const ToolFormPart = obj({
	image: opt(FilePath),

	radius: opt(int({ min: 1, max: 180 })),
	pccImage: opt(FilePath),
	wcs: opt(FilePath),
	output: opt(FilePath),
	stackRuns: opt(FilePath),
	stackName: opt(str({ max: 200 })),
});
export type ToolFormPart = Static<typeof ToolFormPart>;

/** What the backend found of ASTAP. */
export const Astap = obj({
	at: str(),
	/** `""`: none. */
	program: str(),
	dataDir: str(),
	catalogs: arr(CatalogId),
	/** Those whose archive is still there: they aren't unpacked, or not wholly. */
	leftovers: arr(CatalogId),
});
export type Astap = Static<typeof Astap>;

/** What the backend has of Siril's star catalog, by its 48 parts. */
export const Siril = obj({ at: str(), folder: str(), total: int(), missing: arr(int()) });
export type Siril = Static<typeof Siril>;

/** Whether the star catalogs on the net answered the backend. */
export const Online = obj({ at: str(), sources: arr(obj({ name: str(), ok: bool(), ms: MaybeNumber, words: str() })) });
export type Online = Static<typeof Online>;

/** What came of a colour calibration, also of one that failed as far as it got. A null: it didn't tell. */
export const Calibrated = obj({
	/** `""` when it wrote nothing. */
	output: str(),
	channels: arr(str()),
	wcs: str(),
	source: str(),
	/** The catalog's stars in the field, those the fit was made with, and those left after the sigma clip. */
	catalogStars: MaybeNumber,
	fitted: MaybeNumber,
	clipped: MaybeNumber,
	/** Over the stars left. */
	residual: MaybeNumber,
	condition: MaybeNumber,
	/** Three rows of three, none when it isn't told. */
	matrix: arr(arr(num())),
});
export type Calibrated = Static<typeof Calibrated>;

const Span = union([obj({ low: num(), high: num() }), nul()]);
/** What is in the raw stack's folder of lights, by their headers. A null: no file told it. */
export const Scanned = obj({
	folder: str(),
	frames: int(),
	/** How many files' headers the answer holds. */
	looked: int(),
	width: MaybeNumber,
	height: MaybeNumber,
	colorMode: union([str(), nul()]),
	bayer: union([str(), nul()]),
	exposure: Span,
	gain: Span,
	temperature: Span,
	errors: arr(str()),
	warnings: arr(str()),
});
export type Scanned = Static<typeof Scanned>;

/** A phase of the raw stack. `reason`: why it was left out, in the runner's word. */
export const StackPhase = obj({ name: str(), status: str(), part: num(), reason: str() });
export type StackPhase = Static<typeof StackPhase>;
/** A raw stack that is over. A null: it left no report that tells it. */
export const Stacked = obj({
	run: str(),
	folder: str(),
	phases: arr(StackPhase),
	total: MaybeNumber,
	accepted: MaybeNumber,
	rejected: MaybeNumber,
	used: MaybeNumber,
	/** Its pictures, the last made the first. */
	pictures: arr(str()),
	hasReport: bool(),
});
export type Stacked = Static<typeof Stacked>;

/** Where a picture points. A null: the solution doesn't tell. */
export const Solved = obj({
	image: str(),
	wcs: str(),
	ra: MaybeNumber,
	dec: MaybeNumber,
	/** Arc seconds per pixel. */
	scale: MaybeNumber,
	rotation: MaybeNumber,
	/** Degrees. */
	width: MaybeNumber,
	height: MaybeNumber,
});
export type Solved = Static<typeof Solved>;

/**
 * The last one of a kind. `unclear`: no answer came, and it is looked for; `freed`: so, and a person allowed sending again; `unreadable`: it ended well
 * and told nothing that can be read, `words` having what it said; `halfway`: the backend broke it off and may
 * have written a part; `lost`: the backend was started anew and forgot it.
 */
export const ToolJob = obj({
	kind: OrderKind,
	state: oneOf(
		...([
			"sending",
			"running",
			"done",
			"failed",
			"cancelled",
			"refused",
			"unclear",
			"freed",
			"unreadable",
			"halfway",
			"lost",
		] as const),
	),
	/** The backend it was sent to: it is followed and looked for there alone. */
	address: str(),
	/** The backend's job, `""` while none is known and for what it answers at once. */
	job: str(),
	at: str(),
	endedAt: str(),
	/** What it is about: a file, a folder or a catalog. */
	target: str(),
	/** What the files it writes begin with, by which it is held; `""` for what is held by its kind. */
	stem: str(),
	/** The files it writes, as far as they are known before. */
	files: arr(str()),
	/** The backend's words when it went wrong. */
	words: str(),
	/**
	 * How the backend's job for it is known, `type` `""` for what has none; `also`: what else is in its
	 * data, alone or in a list; `before`: the jobs there already.
	 */
	mark: obj({
		type: str(),
		key: str(),
		value: str(),
		also: arr(obj({ key: str(), value: str() })),
		before: arr(str()),
	}),
	solved: union([Solved, nul()]),
	calibrated: union([Calibrated, nul()]),
	scanned: union([Scanned, nul()]),
	stacked: union([Stacked, nul()]),
});
export type ToolJob = Static<typeof ToolJob>;

/** The jobs of a kind, the last sent first. */
export const jobsOf = (jobs: readonly ToolJob[], kind: OrderKind): ToolJob[] =>
	jobs.filter((job) => job.kind === kind).sort((a, b) => b.at.localeCompare(a.at));
/**
 * The job of a kind whose result counts at the backend `address`: the last sent, once it is done. What is shown and what
 * is sent both take it from here.
 */
export function resultJob(jobs: readonly ToolJob[], kind: OrderKind, address: string): ToolJob | undefined {
	const last = jobsOf(jobs, kind).find((job) => job.address === address && job.state !== "unclear");
	return last?.state === "done" ? last : undefined;
}

/** How far one is that goes on. */
export const Progress = obj({
	/** `download`, `extract` and so on, `""` when the backend tells none. */
	stage: str(),
	/** 0 to 1. */
	part: MaybeNumber,
	received: MaybeNumber,
	total: MaybeNumber,
	/** Of several files, how many are done. */
	done: MaybeNumber,
	files: MaybeNumber,
	/** Of a raw stack. */
	phases: arr(StackPhase),
});
export type Progress = Static<typeof Progress>;

export const Tools = obj({
	form: ToolForm,
	jobs: arr(ToolJob),
	/** By the job's kind. */
	progress: map(Progress),
	astap: union([Astap, nul()]),
	siril: union([Siril, nul()]),
	online: union([Online, nul()]),
});
export type Tools = Static<typeof Tools>;

export const Obstacle = obj({ code: str(), what: str(), words: str() });
export type Obstacle = Static<typeof Obstacle>;

/** What an order would do, before anything is done. */
export const ToolPlan = obj({
	/** `failed`: the backend couldn't be asked. */
	kind: oneOf("ready", "blocked", "failed"),
	/** Names exactly this plan: what is started with it is what was shown. */
	token: str(),
	obstacles: arr(Obstacle),
	/** The files it reads. */
	reads: arr(str()),
	/** The files it writes; `exists`: replaced. `real`: where that is, when a link leads there, else `""`. */
	files: arr(obj({ path: str(), exists: bool(), real: str() })),
	/** What the files begin with, for what is known of one without an answer. */
	stem: str(),
	/** The program the backend runs for it and the folder it looks in, `""` for none. */
	program: str(),
	programFolder: str(),
	/** The programs a raw stack's config names otherwise than the saved config (`programs.ts`). */
	programs: arr(ProgramChange),
	/** Where a download is from, and the archives it stores on the way. */
	source: str(),
	archives: arr(str()),
	/** Where it writes files whose names aren't known before, `""` for none. */
	folder: str(),
	/** The size of the download, null for none. */
	bytes: MaybeNumber,
	/** The runs in whose folders it writes. */
	inRuns: arr(str()),
	/** What is computed at the backend now. */
	others: arr(str()),
	/** Whether it computes for long, so that both would be slowed down. */
	computes: bool(),
	/** What there is to know besides, by codes. */
	notes: arr(obj({ code: str(), what: str() })),
});
export type ToolPlan = Static<typeof ToolPlan>;

/** What a person ticked: each is needed where the plan has it. */
export const Agreed = obj({ replace: bool(), intoRun: bool(), besideRun: bool() });
export type Agreed = Static<typeof Agreed>;

/** `moved`: something changed since the plan. `unagreed`: a tick it needs is missing. */
export const ToolStarted = obj({
	kind: oneOf(
		...(["started", "done", "blocked", "moved", "unagreed", "refused", "halfway", "unclear"] as const),
		/** Something works in the folder of the run the target lies in, so nothing was done: `words` names the run. */
		"runActive",
	),
	words: str(),
});
export type ToolStarted = Static<typeof ToolStarted>;

export const ToolCancelled = obj({ kind: oneOf("requested", "none", "refused", "unclear"), words: str() });
export type ToolCancelled = Static<typeof ToolCancelled>;

/** What the backend can be asked for without anything being written. */
export const Look = oneOf("astap", "siril", "online");
export type Look = Static<typeof Look>;

/** Whose values are set. */
export const ValuesOf = oneOf("pcc", "stack");
/** The raw stack's parameters as the backend has them now, none when it didn't answer. */
export const StackParams = obj({
	groups: arr(obj({ id: str(), paths: arr(str()) })),
	params: arr(Param),
	ignored: arr(str()),
});
export type StackParams = Static<typeof StackParams>;

/** Values set beside the config's, null for the config's again: `typed` as a person writes it. */
export const ValueChanges = arr(obj({ path: str({ max: 300 }), typed: union([str({ max: 4000 }), nul()]) }), {
	min: 1,
	max: 200,
});

export const NO_FORM: ToolForm = {
	...{ image: "", dataDir: "", program: "", radius: 180 },
	...{ pccImage: "", wcs: "", output: "", pcc: {} },
	...{ stack: {}, stackRuns: "", stackName: "" },
};
