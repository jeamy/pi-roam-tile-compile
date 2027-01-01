// What the AI chat shows and what can be asked of it: the shapes the server and the page share. The conversations are the
// backend's. They cost its owner money and tell of the runs, so none of this is a part of the table everyone reads: it is
// held apart (`own.ts`), by an Admin of the Pi alone.

import { Problem, RunRef } from "../contract.ts";
import { arr, bool, int, map, nul, num, obj, oneOf, opt, type Static, str, union } from "../shell/objects.ts";

const MaybeNumber = union([num(), nul()]);
const MaybeText = union([str(), nul()]);

/** What the backend takes at most in one question, in bytes of UTF-8. */
export const QUESTION_BYTES = 32_000;
/** What it takes at most of a marked text. */
export const SELECTION_CHARS = 4000;

/** What the AI of the backend may do: nothing, read, or propose changes a person confirms. */
export const Mode = oneOf("off", "read", "write");
export type Mode = Static<typeof Mode>;
export const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"] as const;
export const Effort = oneOf(...EFFORTS);
export type Effort = Static<typeof Effort>;

const RATE = { input: MaybeNumber, output: MaybeNumber, cacheWrite: MaybeNumber, cacheRead: MaybeNumber };
/** What a request costs, all of it, that takes in `from` tokens or more. */
export const Tier = obj({ from: int({ min: 1 }), ...RATE });
export type Tier = Static<typeof Tier>;
/** Dollars per million tokens, null where none is set. `tiers`: by `from`, the lowest first. */
export const Price = obj({ ...RATE, tiers: arr(Tier, { max: 10 }) });
export type Price = Static<typeof Price>;
/** What an owner last saved for a model, and Pi's price then. */
export const Noted = obj({ saved: Price, pi: Price });
export type Noted = Static<typeof Noted>;
/**
 * How the saved price is to Pi's: the `same`, an owner's `own`, or `open` to be taken over. `tiers`: the same but for the
 * tiers, which the backend doesn't take.
 */
export const PriceStand = oneOf("same", "own", "open", "tiers");
export type PriceStand = Static<typeof PriceStand>;
/** `changed`: Pi's price is another one since the last save. `dearer`: large requests cost more than what is saved. */
const STAND = { stand: PriceStand, changed: bool(), dearer: bool() };
export const Limits = obj({ rounds: int(), outputTokens: int(), seconds: int() });
export type Limits = Static<typeof Limits>;
export const Choice = obj({ offer: str(), model: str(), effort: Effort });
export type Choice = Static<typeof Choice>;
/** Whether the backend has a key for an offer, and from where. The key itself is told by nobody. */
export const KeyState = oneOf("missing", "environment", "stored");
export type KeyState = Static<typeof KeyState>;

/** The settings an Admin asks with: no provider's address, no name of a key's variable. */
export const Setup = obj({
	/** The address of the backend they are of. */
	backend: str(),
	mode: Mode,
	offers: arr(obj({ id: str(), name: str(), models: arr(str()), needsKey: bool(), images: bool(), key: KeyState })),
	choice: Choice,
	limits: Limits,
	prices: map(Price),
	/** For the models Pi has a price for. */
	fromPi: map(obj(STAND)),
	budget: MaybeNumber,
});
export type Setup = Static<typeof Setup>;

/** What was spent in the calendar month. `unpriced`: some of it had no price, so the sum is too low. */
export const Usage = obj({
	month: str(),
	spent: num(),
	reserved: num(),
	budget: MaybeNumber,
	unpriced: bool(),
	models: arr(
		obj({
			...{ offer: str(), model: str(), rounds: int(), estimated: int(), unpriced: int() },
			...{ input: num(), output: num(), cost: num() },
		}),
	),
});
export type Usage = Static<typeof Usage>;

/** What an answer cost. `cost`: null when a round of it had no price. */
export const Cost = obj({ rounds: int(), input: num(), output: num(), cost: MaybeNumber, estimated: bool() });
export type Cost = Static<typeof Cost>;

export const CardState = oneOf(
	...(["reading", "waiting", "running", "applied", "dismissed", "expired", "gone", "unread"] as const),
	/** What it asks for was sent from here, and the backend still has it as open. */
	"sent",
);
export type CardState = Static<typeof CardState>;
/** What the AI proposes; nothing of it happens before a person says so. `changes`: of the config, the values as JSON. */
export const Card = obj({
	id: str(),
	tool: str(),
	title: str(),
	target: str(),
	diff: str(),
	/** ISO, `""` when not told. */
	expires: str(),
	state: CardState,
	/** `json`: `null` when the value is too `long` to be shown. */
	changes: arr(obj({ path: str(), json: str(), why: str(), long: bool() })),
	/**
	 * Why none of its values can be taken or saved here: one is too `long` to be shown, or the card holds something that
	 * can't be shown as it is (`odd`). What isn't seen whole isn't confirmed.
	 */
	locked: oneOf("", "long", "odd"),
	/** What it asks for besides changes, as text for people: shortened, and nothing unseen in it. */
	args: arr(obj({ name: str(), value: str() })),
	/** The same as it is, to fill in a look with. `json`: `null` when it is too `long` for that. */
	given: arr(obj({ name: str(), json: str(), long: bool() })),
});
export type Card = Static<typeof Card>;

export const Part = union([
	obj({ kind: oneOf("text"), text: str() }),
	/** A tool the AI called. `code`: `OK`, or why it failed; `""` while it goes on. */
	obj({ kind: oneOf("tool"), call: str(), tool: str(), input: str(), code: str(), words: str() }),
	obj({ kind: oneOf("card"), card: str() }),
]);
export type Part = Static<typeof Part>;

/** `subject`: the backend's form of what the question is about, `resolved` what the backend made of it. */
export const Entry = obj({
	id: str(),
	by: oneOf("person", "model", "program"),
	at: str(),
	model: str(),
	parts: arr(Part),
	subject: str(),
	resolved: str(),
	/** What the program added to the question, such as what became of a card. */
	notes: arr(str()),
	cost: union([Cost, nul()]),
	/** The answer broke off. */
	broken: bool(),
});
export type Entry = Static<typeof Entry>;

/** The conversation the table shows, `id` `""` for a new one. `bytes`: its history's size, which is sent every time. */
export const Talk = obj({
	id: str(),
	title: str(),
	state: oneOf("none", "reading", "ready", "gone", "failed"),
	entries: arr(Entry),
	/** Older entries are left out here; the AI gets them all the same. */
	cut: bool(),
	bytes: int(),
	cards: arr(Card),
});
export type Talk = Static<typeof Talk>;

/**
 * How an answer ended. `lost`: the connection broke; `restarted`: the Pi did, and nobody knows how far it came;
 * `unsent`: the question never left after all; `elsewhere`: the table was turned to another backend meanwhile.
 */
export const End = oneOf(
	...([
		"",
		"done",
		"program",
		"cut",
		"refused",
		"stopped",
		"rounds",
		"failed",
		"lost",
		"restarted",
		"unsent",
		"elsewhere",
	] as const),
);
export type End = Static<typeof End>;

/** The last question asked at this table, with its answer as far as it came. */
export const Answer = obj({
	once: str(),
	at: str(),
	/** Who asked, by name. */
	by: str(),
	conversation: str(),
	question: str(),
	subject: str(),
	/** The program answers itself where no model can be asked: that costs nothing. */
	free: bool(),
	parts: arr(Part),
	cost: union([Cost, nul()]),
	stopping: bool(),
	end: End,
	/** With `failed`: the backend's code and words. */
	code: str(),
	words: str(),
	/** Whether the conversation as it is stored has it by now. */
	stored: bool(),
});
export type Answer = Static<typeof Answer>;

/** What the table's head and wires tell, apart from the talk: it changes seldom. */
export const Brief = obj({
	state: oneOf("reading", "ready", "failed"),
	mode: Mode,
	/** The conversation shown, `""` for a new one. */
	conversation: str(),
	spent: num(),
	budget: MaybeNumber,
	going: bool(),
	/** The last question of the conversation, shortened. */
	last: str(),
	/** What was last asked about, by its kind (`config`, `log`, ...). */
	subjects: map(obj({ form: str(), at: str() })),
	/** Cards that wait. */
	waiting: int(),
	/** The last proposal's title with its time. */
	proposal: str(),
});
export type Brief = Static<typeof Brief>;

/** Why the AI can't be read. `closed`: the backend offers it on its own machine alone. */
export const Reach = obj({ state: oneOf("reading", "ready", "failed"), problem: Problem, closed: bool() });
export type Reach = Static<typeof Reach>;

const Path = str({ min: 1, max: 300 });
/** What a question can be about, for the kinds the backend knows; the server makes its form of it. */
export const Subject = union([
	/** A parameter; an open change of the table goes along as a draft. */
	obj({ kind: oneOf("param"), path: Path }),
	obj({ kind: oneOf("run"), run: RunRef }),
	obj({ kind: oneOf("phase"), run: RunRef, phase: str({ min: 1, max: 80 }) }),
	/** A line of a run's log, found by its text. */
	obj({ kind: oneOf("log"), run: RunRef, text: str({ min: 1, max: SELECTION_CHARS }) }),
	obj({ kind: oneOf("file"), run: RunRef, path: str({ min: 1, max: 1024 }) }),
	/** The picture open in the table's live editor, which the AI may add steps to. */
	obj({ kind: oneOf("edit") }),
]);
export type Subject = Static<typeof Subject>;

/** What the backend makes of a subject now. It reads it again as the question is asked. */
export const Looked = obj({
	kind: oneOf("ready", "refused"),
	/** The address of the backend that made it. */
	backend: str(),
	code: str(),
	words: str(),
	form: str(),
	/** The open change of a parameter as JSON, null without one: a draft, not the saved config. */
	draft: MaybeText,
	resolved: str(),
	ref: str(),
	conversation: str(),
});
export type Looked = Static<typeof Looked>;

export const Language = oneOf("de", "en");
const Conversation = str({ max: 40 });
export const Once = str({ min: 8, max: 100 });
export const Question = obj({
	/** Named by the page once per question: however often it comes, it is asked once. */
	once: Once,
	text: str({ min: 1, max: QUESTION_BYTES }),
	/** `""` begins a new one. */
	conversation: Conversation,
	about: union([obj({ subject: Subject, ref: str({ max: 60 }), draft: MaybeText }), nul()]),
	/** What the person saw it would be asked with: with anything else it isn't sent. */
	seen: obj({ backend: str(), offer: str(), model: str(), effort: str(), free: bool() }),
	language: Language,
});
export type Question = Static<typeof Question>;
/**
 * What became of a question. `asked`: the backend took it; `repeated`: this very one was asked before. With all others
 * nothing was sent to a model.
 */
export const Asked = obj({
	kind: oneOf("asked", "repeated", "busy", "moved", "draft", "budget", "noPrice", "off", "notSent", "refused"),
	code: str(),
	words: str(),
});
export type Asked = Static<typeof Asked>;

/** `open`: the values are in the draft, the card still waits in the backend. */
export const Taken = obj({
	kind: oneOf("taken", "open", "none", "notWaiting", "locked", "moved", "failed"),
	code: str(),
	words: str(),
});
export type Taken = Static<typeof Taken>;
/**
 * `unclear`: no answer came, and the card doesn't tell either. It isn't sent again. `program`: it names a program the
 * backend would run; `notAllowed`: something the schema doesn't have or allow. Both go through the draft, if at all.
 */
export const Applied = obj({
	kind: oneOf(
		...(["applied", "dismissed", "refused", "draftOpen", "notWaiting", "notHere", "unclear"] as const),
		...(["locked", "program", "notAllowed", "moved"] as const),
	),
	code: str(),
	words: str(),
});
export type Applied = Static<typeof Applied>;

export const Found = obj({
	items: arr(obj({ id: str(), title: str(), at: str() })),
	/** Where the next ones begin, `""` at the end. */
	next: str(),
});
export type Found = Static<typeof Found>;

export const EXCLUSIONS = ["test_run", "invalid_data", "unreliable_measurements", "user_choice"] as const;
export const Exclusion = oneOf(...EXCLUSIONS);
/** A run in the learning archive as its newest snapshot has it. */
export const Learned = obj({
	uid: str(),
	run: str(),
	at: str(),
	status: str(),
	stage: str(),
	issues: int(),
	/** Whether its folder is still there. */
	files: str(),
	excluded: bool(),
	why: str(),
	/** Whether a small picture of its result is archived. */
	preview: bool(),
});
export type Learned = Static<typeof Learned>;
export const Snapshot = obj({ id: str(), at: str(), status: str(), stage: str(), issues: int() });
export type Snapshot = Static<typeof Snapshot>;

/**
 * The whole settings, for an owner. `backend`: the address they are of; `stamp`: of that and of the settings as they were
 * read. Whatever changes something names both, so that nothing is written over or sent to a backend that wasn't seen.
 */
export const Offer = obj({
	id: str({ min: 1, max: 40, pattern: "^[a-z0-9_]+$" }),
	name: str({ max: 80 }),
	api: oneOf("anthropic", "openai"),
	address: str({ max: 500 }),
	models: arr(str({ min: 1, max: 200 }), { max: 200 }),
	needsKey: bool(),
	images: bool(),
	effortField: str({ max: 40 }),
	eagerInput: bool(),
});
export type Offer = Static<typeof Offer>;
export const Settings = obj({
	backend: str(),
	stamp: str(),
	mode: Mode,
	effective: Mode,
	/** The most the backend's environment allows. */
	ceiling: Mode,
	offers: arr(Offer),
	keys: map(obj({ state: KeyState, variable: str() })),
	choice: Choice,
	limits: Limits,
	prices: map(Price),
	/** Pi's own prices, for the models it has one for. */
	fromPi: map(obj({ price: Price, ...STAND })),
	/** The backend left out the tiers it was last sent. */
	noTiers: bool(),
	budget: MaybeNumber,
	/** Where an MCP client connects; `token`: whether it has to show one. */
	mcp: opt(obj({ address: str(), token: bool() })),
});
export type Settings = Static<typeof Settings>;

/** One part of the settings, set as a whole. */
export const Change = union([
	obj({ part: oneOf("mode"), mode: Mode }),
	obj({ part: oneOf("choice"), choice: Choice }),
	obj({ part: oneOf("limits"), limits: Limits }),
	obj({ part: oneOf("budget"), budget: union([num({ min: 0, max: 1_000_000 }), nul()]) }),
	/** `pi`: Pi's prices as they were shown beside them. */
	obj({ part: oneOf("prices"), prices: map(Price), pi: map(Price) }),
	obj({ part: oneOf("offers"), offers: arr(Offer, { max: 20 }) }),
]);
export type Change = Static<typeof Change>;
export const Seen = obj({ backend: str({ max: 300 }), stamp: str({ max: 100 }) });
export type Seen = Static<typeof Seen>;
/**
 * `moved`: the settings, or the backend, are others than those seen. `notLocal`: a key goes to a backend on this machine
 * alone, for on its way to another one it could be read.
 */
export const Changed = obj({ kind: oneOf("saved", "moved", "refused", "unclear", "notLocal"), words: str() });
export type Changed = Static<typeof Changed>;
export const Probed = obj({ ok: bool(), code: str(), words: str(), ms: int() });
export type Probed = Static<typeof Probed>;
export const Models = obj({ ok: bool(), code: str(), words: str(), models: arr(obj({ id: str(), name: str() })) });
export type Models = Static<typeof Models>;
