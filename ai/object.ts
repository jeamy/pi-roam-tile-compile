// The AI at a table, for everyone who holds it: one conversation, one question at a time. A question goes out by a
// person's call of `ask` alone, once: it is written down before it is sent, and neither a broken connection, a restart
// nor another try of the page sends it again. Everything else here reads, or acts on a card a person pressed.

import { defaultAddress } from "../backend/address.ts";
import { BackendFailure, problemOf } from "../backend/failure.ts";
import { plain } from "../backend/plain.ts";
import { utf8Length } from "../bytes.ts";
import type { Param } from "../config/catalog.ts";
import { readValue, typedOf } from "../config/values.ts";
import { TableEditor } from "../editor/own.ts";
import { AddressValue, TableDesk, TableFeed } from "../own.server.ts";
import { isProgramKey } from "../programs.ts";
import { type Ctx, type FacetHost, invalid, type PiRoamPrincipal } from "../shell/objects.ts";
import { Holds, keeperOf } from "../shell/orders.ts";
import { piPrices } from "../shell/prices.ts";
import { checkCaller } from "../shell/rights.ts";
import { ServerRuntime } from "../shell/serve.ts";
import { sleep } from "../sleep.ts";
import { type Asking, askOnce, type Outcome } from "./ask.ts";
import {
	applyCard,
	codeOf,
	dismissCard,
	findTalks,
	isCardId,
	isTalkId,
	readCard,
	readSettings,
	readTalk,
	readUsage,
	refer,
	removeTalk,
	type Stored,
	setupOf,
	talkOfRef,
} from "./calls.ts";
import { asUsed, onCards } from "./carried.ts";
import { isFree, NO_COST, outlookOf, plusRound } from "./costs.ts";
import { aiMessages } from "./messages.ts";
import {
	type Answer,
	type Applied,
	type Asked,
	type Brief,
	type Card,
	type Looked,
	type Part,
	QUESTION_BYTES,
	type Question,
	type Reach,
	type Setup,
	type Subject,
	type Taken,
	type Talk,
	type Usage,
} from "./model.ts";
import { AiValue, TableAi } from "./own.server.ts";
import { comparedWith, PriceNotes } from "./price-notes.ts";
import { type EditorOrder, NO_TALK } from "./reading.ts";
import { formOf, kindOf } from "./subjects.ts";

/** An answer is seen through also when nobody looks: the backend lets none take longer than half an hour. */
const LINGER_MS = 31 * 60_000;
/** The page is told of new text this often. */
const TELL_MS = 150;
/** For how long the backend may take to say that it took a question. */
const TAKEN_MS = 15_000;
/** When a conversation is read for an answer that isn't in it yet. */
const STORED_MS = [0, 3000, 10_000];
/** So many cards of a conversation are looked at: the last ones. */
const CARDS = 20;
const KNOWN = 50;
/** The most of an answer that is held while it comes: the whole of it is in the conversation as stored. */
const ANSWER_CHARS = 400_000;
const ANSWER_PARTS = 1000;
/** The tool whose cards the table can carry out itself. */
export const CONFIG_TOOL = "tc_config_vorschlag";
/** The tool that works in the live editor's session. */
const EDITOR_TOOL = "tc_live_editor";
/** So many commands of the live editor one answer may ask for. */
const ORDERS = 10;

export function serveAi(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TableAi,
		({ table }, self) => {
			const address = AddressValue.at(self, table);
			const kept = AiValue.at(self, table);
			const desk = self.get(TableDesk, { table });
			const feed = self.get(TableFeed, { table });
			const editor = self.get(TableEditor, { table });
			const holds = keeperOf(self.get(Holds, {}));
			const runtime = self.registry(ServerRuntime);
			const notes = self.get(PriceNotes, {});
			const besidePi = async (stored: Stored, ctx: Ctx<PiRoamPrincipal>) =>
				comparedWith(await piPrices(runtime, stored.offers), stored, notes, ctx);
			const reach = self.writable<Reach>({ state: "reading", problem: "none", closed: false });
			const setup = self.writable<Setup | null>(null);
			const usage = self.writable<Usage | null>(null);
			const talk = self.writable<Talk>(NO_TALK);
			const answer = self.writable<Answer | null>(null);

			// The object's own context: what was sent is seen through also when the page closes.
			let live: Ctx<PiRoamPrincipal> | undefined;
			let life = new AbortController();
			/** The question being prepared or answered. */
			let busy: Preparing | undefined;
			const applying = new Map<string, Promise<Applied>>();

			const addressNow = () => address.value.value || defaultAddress();
			const reachable = () => reachableAt(addressNow());
			const own = (): Ctx<PiRoamPrincipal> => {
				if (live !== undefined) return live;
				throw invalid("args", "tile-compile: the table isn't ready yet", {
					message: aiMessages.message("noBackend"),
				});
			};
			const within = (ctx: Ctx<PiRoamPrincipal>) =>
				ctx.abortSignal === undefined ? life.signal : AbortSignal.any([ctx.abortSignal, life.signal]);

			/** Reads what a question depends on; the last known stays while the backend is away. */
			async function readNow(signal: AbortSignal, from?: string): Promise<{ setup: Setup; usage: Usage }> {
				try {
					const at = from ?? reachable();
					const [stored, used] = await Promise.all([readSettings(at, signal), readUsage(at, signal)]);
					const now = setupOf({ ...stored, ...(await besidePi(stored, own())) });
					if (at === addressNow()) {
						setup.set(now);
						usage.set(used);
						reach.set({ state: "ready", problem: "none", closed: false });
					}
					return { setup: now, usage: used };
				} catch (error) {
					if (!signal.aborted) {
						// The backend offers its AI to its own machine alone, and says of it elsewhere that it isn't there.
						const closed = error instanceof BackendFailure && error.answer?.status === 404;
						const problem = addressNow() === undefined ? "badDefault" : problemOf(error);
						reach.set({ state: "failed", problem, closed });
					}
					throw error;
				}
			}
			const poll = (signal: AbortSignal) => readNow(signal).then(readCards, () => {});

			const setCard = (card: Card) =>
				talk.set({ ...talk.value, cards: talk.value.cards.map((one) => (one.id === card.id ? card : one)) });
			/** The card as it stands, for the tables of this Pi: one that was used here isn't open any more. */
			async function cardAt(at: string, id: string, signal: AbortSignal): Promise<Card | undefined> {
				const card = await readCard(at, id, signal);
				return card === undefined || live === undefined ? card : asUsed(holds, at, card, live);
			}
			/** Looks how the cards stand that may still change. */
			async function readCards(): Promise<void> {
				const [at, signal] = [addressNow(), life.signal];
				if (at === undefined || setup.value?.mode === "off") return;
				const open = talk.value.cards
					.slice(-CARDS)
					.filter(({ state }) => ["reading", "waiting", "running", "unread", "sent"].includes(state));
				await Promise.all(
					open.map(async (card) => {
						const now = await cardAt(at, card.id, signal).catch(() => "unread" as const);
						if (signal.aborted) return;
						if (now === undefined) setCard({ ...card, state: "gone" });
						else if (now !== "unread") setCard(now);
						else if (card.state === "reading") setCard({ ...card, state: "unread" });
					}),
				);
			}

			/** Reads the conversation as it is stored now. */
			async function readStored(id: string): Promise<void> {
				if (id === "") return talk.set(NO_TALK);
				const { signal } = life;
				if (talk.value.id !== id) talk.set({ ...NO_TALK, id, state: "reading" });
				let next: Talk;
				try {
					const stored = await readTalk(reachable(), id, signal);
					const known = new Map(talk.value.cards.map((card) => [card.id, card]));
					next =
						stored === undefined
							? { ...NO_TALK, id, state: "gone" }
							: { ...stored, cards: stored.cards.map((card) => known.get(card.id) ?? card) };
				} catch {
					next = talk.value.state === "ready" ? talk.value : { ...NO_TALK, id, state: "failed" };
				}
				if (signal.aborted || kept.value.value.conversation !== id) return;
				talk.set(next);
				await readCards();
			}

			self.on(kept.value, ({ value }) => {
				if (value.conversation !== talk.value.id && live !== undefined) void readStored(value.conversation);
			});
			/** The backend this object began with, or was turned to since. */
			let asks: string | undefined;
			self.on(address.value, () => {
				if (live === undefined || addressNow() === asks) return;
				asks = addressNow();
				// Another backend: nothing of the first one's is shown, and its answer is given up.
				life.abort();
				life = new AbortController();
				busy?.asking?.cut();
				reach.set({ state: "reading", problem: "none", closed: false });
				setup.set(null);
				usage.set(null);
				talk.set(NO_TALK);
				answer.set(null);
				void poll(life.signal);
			});
			self.onLive(async (ctx) => {
				live = ctx;
				const changed = (card: string) => {
					if (talk.value.cards.some(({ id }) => id === card)) void readCards().catch(() => {});
				};
				onCards.add(changed);
				asks = addressNow();
				const { asked, conversation } = kept.value.value;
				if (asked !== null && busy === undefined) {
					// The Pi ended with an answer under way. The backend took that for a stop; it isn't asked again.
					answer.set({ ...answerOf(asked), end: "restarted", stored: true });
					await kept.update((now) => ({ ...now, asked: null }), ctx);
				}
				await Promise.all([poll(life.signal), readStored(conversation)]);
				await new Promise<void>((done) => {
					if (ctx.abortSignal === undefined || ctx.abortSignal.aborted) return done();
					ctx.abortSignal.addEventListener("abort", () => done(), { once: true });
				});
				onCards.delete(changed);
				live = undefined;
				life.abort();
				busy?.asking?.cut();
			});

			const sessionFor = async ({ kind }: Subject) => (kind === "edit" ? editor.session(own()) : "");

			async function look(
				backend: string,
				subject: Subject,
				conversation: string,
				language: "de" | "en",
				signal: AbortSignal,
			): Promise<Looked> {
				const nothing = {
					...{ backend, form: "", draft: null, resolved: "", ref: "", conversation: "" },
					...{ code: "", words: "" },
				};
				const form = formOf(subject, feed.runs.value, desk.draft.value, await sessionFor(subject));
				if (!form.ok) return { ...nothing, kind: "refused", code: form.code };
				const draft: unknown = form.draft === null ? undefined : JSON.parse(form.draft);
				try {
					const made = await refer(
						backend,
						{ form: form.form, conversation, draft, selection: form.selection, language },
						signal,
					);
					return { ...nothing, kind: "ready", form: form.form, draft: form.draft, ...made };
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					const { code = "", words = "" } = error.answer ?? {};
					return { ...nothing, kind: "refused", form: form.form, code: code || problemOf(error), words };
				}
			}

			async function ask(
				question: Question,
				by: string,
				caller: string,
				page: string,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Asked> {
				const no = (kind: Asked["kind"], code = "", words = ""): Asked => ({ kind, code, words });
				const { once, text, about, seen, language } = question;
				if (busy?.once === once || kept.value.value.known.includes(once)) return no("repeated");
				if (busy !== undefined) return no("busy");
				// Read once: all of it goes to the backend the question was looked at with, or nowhere.
				const at = addressNow();
				if (at === undefined || at !== seen.backend) return no("moved", "BACKEND");
				const mine: Preparing = { once, late: false };
				busy = mine;
				let going = false;
				try {
					const signal = within(ctx);
					// Someone else opened another conversation meanwhile: it isn't asked into that one.
					if (question.conversation !== kept.value.value.conversation) return no("moved", "CONVERSATION");
					if (utf8Length(text) > QUESTION_BYTES || text.trim() === "") return no("refused", "TOO_LONG");
					let now: Awaited<ReturnType<typeof readNow>>;
					try {
						now = await readNow(signal, at);
					} catch (error) {
						if (!(error instanceof BackendFailure)) throw error;
						return no("notSent", codeOf(error) || problemOf(error));
					}
					const { choice, mode } = now.setup;
					if (mode === "off") return no("off");
					const free = isFree(now.setup);
					const same = choice.offer === seen.offer && choice.model === seen.model && choice.effort === seen.effort;
					if (free !== seen.free || !(same || free)) return no("moved", "MODEL");
					if (!free) {
						const { state } = outlookOf(now.setup, now.usage, talk.value.bytes + utf8Length(text));
						if (state === "reached") return no("budget");
						if (state === "noPrice") return no("noPrice");
					}
					let form = "";
					let [conversation, ref] = [question.conversation, about?.ref ?? ""];
					if (about !== null) {
						const { subject } = about;
						const draft = subject.kind === "param" ? desk.draft.value.edits[subject.path]?.json : undefined;
						if ((draft ?? null) !== about.draft) return no("draft");
						// A reference belongs to one conversation: for another it is made again. One of the live editor names
						// its session, and there may be another by now.
						const isOld = subject.kind === "edit" || talkOfRef(ref) === "";
						if (isOld || (conversation !== "" && talkOfRef(ref) !== conversation)) {
							const looked = await look(at, subject, conversation || talkOfRef(ref), language, signal);
							if (looked.kind !== "ready") return no("refused", looked.code, looked.words);
							ref = looked.ref;
						}
						conversation = talkOfRef(ref);
						const made = formOf(subject, feed.runs.value, desk.draft.value, await sessionFor(subject));
						if (made.ok) form = made.form;
					}
					// Asked for again: the reads took their time, and the right may be gone.
					await checkCaller(caller);
					const asked = { once, at: new Date().toISOString(), by, conversation };
					// Written down first: should the Pi stop now, nobody asks it again.
					await kept.update((now) => ({ ...now, asked, known: [...now.known, once].slice(-KNOWN) }), own());
					// Whoever left before it was sent didn't want it, nor who was turned to another backend.
					if (signal.aborted || addressNow() !== at) {
						await forget(once);
						return addressNow() === at ? no("notSent") : no("moved", "BACKEND");
					}
					const { offer, model } = choice;
					const sending = { text, conversation, ref, language, offer, model, free };
					const { taken, over } = follow(at, mine, page, sending, {
						...answerOf(asked),
						...{ question: plain(text), subject: form, free },
					});
					mine.asking = over.asking;
					going = true;
					const here = life.signal;
					let first = await Promise.race([taken, over.outcome, sleep(TAKEN_MS, here)]);
					// The wait was broken off, and the connection with it: whether the question had left is known at once.
					if (first === undefined && here.aborted) first = await over.outcome;
					if (first === undefined || first === "taken" || (first.sent && first.end === "lost")) {
						// From here on the person takes it for asked: whatever comes of it has to be told.
						mine.late = first === undefined;
						return no("asked");
					}
					if (!first.sent && addressNow() !== at) return no("moved", "BACKEND");
					if (first.end === "moved") return no("moved", "MODEL");
					if (first.end === "failed") return no("refused", first.code, first.words);
					return first.sent ? no("asked") : no("notSent");
				} finally {
					if (!going && busy === mine) busy = undefined;
				}
			}

			/** Takes out the question under way; `unsent` names one that never left, which may still be asked. */
			const forget = (unsent?: string) =>
				kept.update(
					({ known, ...now }) => ({ ...now, asked: null, known: known.filter((one) => one !== unsent) }),
					own(),
				);

			/** Sends the question and follows its answer to the end, whoever still looks. */
			function follow(
				at: string,
				mine: Preparing,
				page: string,
				sending: Parameters<typeof askOnce>[1],
				begun: Answer,
			) {
				let now = begun;
				// Over once the table asks another backend, or this object ends: then nothing of it is shown any more.
				const { signal } = life;
				const before = Number(talk.value.id === sending.conversation ? (talk.value.entries.at(-1)?.id ?? -1) : -1);
				let telling: ReturnType<typeof setTimeout> | undefined;
				const tell = () => {
					clearTimeout(telling);
					telling = undefined;
					if (!signal.aborted) answer.set(now);
				};
				const soon = () => {
					telling ??= setTimeout(tell, TELL_MS);
				};
				// However much comes: an answer is held whole for everyone at the table.
				let room = ANSWER_CHARS;
				const add = (part: Part) => {
					if (now.parts.length >= ANSWER_PARTS) return;
					now = { ...now, parts: [...now.parts, part] };
					tell();
				};
				let isTaken = false;
				let take = (_: "taken") => {};
				const taken = new Promise<"taken">((done) => {
					take = done;
				});
				answer.set(now);
				const orders: EditorOrder[] = [];
				// One after the other, and what fails there is the editor's to tell.
				let edits: Promise<unknown> = Promise.resolve();
				const edit = (act: (ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>) => {
					edits = edits.then(() => (live === undefined ? undefined : act(live))).catch(() => {});
				};
				edit((ctx) => editor.aiActs({ acts: true }, ctx));
				const asking = askOnce(at, sending, {
					order: (order) => {
						if (orders.length < ORDERS) orders.push(order);
					},
					taken: (conversation, free) => {
						isTaken = true;
						now = { ...now, conversation, free };
						tell();
						if (!signal.aborted && isTalkId(conversation) && conversation !== kept.value.value.conversation) {
							if (talk.value.id !== conversation) talk.set({ ...NO_TALK, id: conversation, state: "ready" });
							void kept.update((stored) => ({ ...stored, conversation }), own()).catch(() => {});
						}
						take("taken");
					},
					text: (all) => {
						if (room <= 0 || now.parts.length > ANSWER_PARTS) return;
						const text = all.length <= room ? all : `${all.slice(0, room)} …`;
						room -= all.length;
						const last = now.parts.at(-1);
						const parts: Part[] =
							last?.kind === "text"
								? [...now.parts.slice(0, -1), { kind: "text", text: last.text + text }]
								: [...now.parts, { kind: "text", text }];
						now = { ...now, parts };
						soon();
					},
					tool: add,
					result: (call, code, words) => {
						const parts = now.parts.map((part) =>
							part.kind === "tool" && part.call === call ? { ...part, code, words } : part,
						);
						now = { ...now, parts };
						tell();
						const isEditor = now.parts.some(
							(part) => part.kind === "tool" && part.call === call && part.tool === EDITOR_TOOL,
						);
						if (isEditor && !signal.aborted) edit((ctx) => editor.heard(ctx));
					},
					card: (card) => {
						if (signal.aborted) return;
						const others = talk.value.cards.filter(({ id }) => id !== card.id);
						talk.set({ ...talk.value, cards: [...others, card] });
						add({ kind: "card", card: card.id });
					},
					round: (round) => {
						now = { ...now, cost: plusRound(now.cost ?? NO_COST, round) };
						tell();
					},
				});
				const outcome = asking.done.then(async (outcome: Outcome) => {
					const { sent, end, code, words } = outcome;
					if (!signal.aborted) {
						edit((ctx) => editor.heard(ctx));
						// Whoever stopped the answer wants nothing more of it.
						if (end === "done")
							for (const order of orders) edit((ctx) => editor.aiWants({ ...order, caller: page }, ctx));
					}
					edit((ctx) => editor.aiActs({ acts: false }, ctx));
					// Refused before it was taken, or never sent: there is no answer to tell of.
					const nothing = !isTaken && !(sent && end === "lost");
					now = { ...now, end: sent && end !== "moved" ? end : "unsent", code, words, stopping: false };
					clearTimeout(telling);
					busy = undefined;
					if (signal.aborted) {
						// This object ends: what stays written down is found by the next start.
						if (live === undefined) return outcome;
						// Another backend: of the first one's answer nothing is shown but that there is one, or that none is.
						if (sent) answer.set({ ...begun, conversation: "", subject: "", end: "elsewhere" });
						else if (mine.late) answer.set({ ...now, conversation: "", subject: "" });
						await forget(sent ? undefined : mine.once).catch(() => {});
						return outcome;
					}
					answer.set(nothing && !mine.late ? null : now);
					await forget(sent ? undefined : mine.once).catch(() => {});
					if (!nothing) void afterwards(now.conversation, before);
					return outcome;
				});
				return { taken, over: { asking, outcome } };
			}

			/** Reads what the backend kept of the answer, and what it cost. */
			async function afterwards(conversation: string, before: number): Promise<void> {
				void poll(life.signal);
				if (!isTalkId(conversation)) return;
				for (const ms of STORED_MS) {
					await sleep(ms, life.signal);
					// Another question by now, or another conversation: this one's end isn't shown any more.
					if (life.signal.aborted || busy !== undefined || kept.value.value.conversation !== conversation) return;
					await readStored(conversation);
					const { entries } = talk.value;
					const at = entries.findIndex(({ id, by }) => by === "person" && Number(id) > before);
					const now = answer.value;
					if (now === null || now.conversation !== conversation) return;
					if (at >= 0 && (now.parts.length === 0 || entries.length > at + 1)) {
						return answer.set({ ...now, stored: true });
					}
				}
			}

			const waits = async (at: string, card: string, signal: AbortSignal): Promise<Card | undefined> => {
				if (!isCardId(card)) return undefined;
				const now = await cardAt(at, card, signal);
				if (now !== undefined) setCard(now);
				return now;
			};

			async function take(
				{ card, paths, owner }: { card: string; paths: readonly string[]; owner: boolean },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Taken> {
				const said = (kind: Taken["kind"], code = "", words = ""): Taken => ({ kind, code, words });
				const [at, signal] = [reachable(), within(ctx)];
				let now: Card | undefined;
				try {
					now = await waits(at, card, signal);
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return said("failed", codeOf(error) || problemOf(error), error.answer?.words);
				}
				// One that ran out can't be carried out any more, but its values are as good for a draft as any.
				if (now === undefined || (now.state !== "waiting" && now.state !== "expired")) {
					return said("notWaiting", now?.state ?? "gone");
				}
				if (now.locked !== "") return said("locked");
				if (addressNow() !== at) return said("moved");
				// The values are the card's as the backend has it, never the page's.
				const changes = now.changes
					.filter(({ path }) => paths.includes(path))
					.map(({ path, json }) => ({ path, typed: typedOf(json) }));
				if (now.tool !== CONFIG_TOOL || changes.length === 0) return said("none");
				// A value the schema refuses throws, in words, and nothing is taken.
				await desk.editParams({ changes, from: "ai", owner }, ctx);
				if (now.state === "expired") return said("taken");
				// Left waiting, the old page could save the same values once more.
				const left = await dismissCard(at, card, life.signal).catch((error: unknown) => error);
				if (left !== undefined) return said("open", codeOf(left));
				setCard({ ...now, state: "dismissed" });
				return said("taken");
			}

			async function apply(card: string, once: string, caller: string, ctx: Ctx<PiRoamPrincipal>): Promise<Applied> {
				const said = (kind: Applied["kind"], code = "", words = ""): Applied => ({ kind, code, words });
				const at = reachable();
				// Saved past an open draft, the config would change under it.
				const isDrafted = () => Object.keys(desk.draft.value.edits).length > 0;
				if (isDrafted()) return said("draftOpen");
				let now: Card | undefined;
				try {
					now = await waits(at, card, within(ctx));
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return said("refused", codeOf(error) || problemOf(error), error.answer?.words);
				}
				if (now === undefined || now.state !== "waiting") return said("notWaiting", now?.state ?? "gone");
				if (now.tool !== CONFIG_TOOL) return said("notHere");
				const { params } = await desk.catalog(ctx);
				const no = unsaveable(now, params);
				if (no !== undefined) return said(no);
				await checkCaller(caller);
				// Asked last, with nothing awaited between it and the sending: all of the above took its time.
				if (addressNow() !== at) return said("moved");
				if (isDrafted()) return said("draftOpen");
				const told = (state: Card["state"]) => setCard({ ...now, state });
				try {
					// Not the caller's signal: once sent it is seen through.
					const words = await applyCard(at, card, once, AbortSignal.timeout(130_000));
					told("applied");
					if (live !== undefined) void desk.askAgain(live).catch(() => {});
					return said("applied", "", words);
				} catch (error) {
					const answer = error instanceof BackendFailure ? error.answer : undefined;
					const after = await waits(at, card, life.signal).catch(() => undefined);
					if (after?.state === "applied") {
						if (live !== undefined) void desk.askAgain(live).catch(() => {});
						return said("applied");
					}
					// Only an answer that says no is a no.
					if (answer !== undefined && (answer.status < 500 || answer.code !== "")) {
						return said("refused", answer.code, answer.words);
					}
					return said("unclear");
				}
			}

			return {
				reach: self.derive([reach], ([value]) => value),
				setup: self.derive([setup], ([value]) => value),
				usage: self.derive([usage], ([value]) => value),
				talk: self.derive([talk], ([value]) => value),
				answer: self.derive([answer], ([value]) => value),
				brief: self.derive([reach, setup, usage, talk, answer], ([reach, setup, usage, talk, answer]) =>
					briefOf(reach, setup, usage, talk, answer),
				),
				refresh: async () => {
					await Promise.all([
						poll(life.signal),
						busy === undefined ? readStored(kept.value.value.conversation) : undefined,
					]);
					return null;
				},
				poll: async () => {
					await poll(life.signal);
					return null;
				},
				look: ({ subject, conversation, language }, ctx) =>
					look(reachable(), subject, conversation, language, within(ctx)),
				ask: ({ question, by, caller, page }, ctx) => ask(question, by, caller, page, ctx),
				stop: async () => {
					if (busy?.asking === undefined || answer.value === null) return null;
					answer.set({ ...answer.value, stopping: true });
					busy.asking.stop();
					return null;
				},
				settle: async () => {
					if (busy === undefined) answer.set(null);
					return null;
				},
				find: ({ query, from }, ctx) => findTalks(reachable(), query, from, within(ctx)).catch(inWords),
				open: async ({ conversation }, ctx) => {
					if (busy !== undefined) throw goesOn();
					if (conversation !== "" && !isTalkId(conversation)) throw noTalk();
					answer.set(null);
					await kept.update((now) => ({ ...now, conversation }), ctx);
					return null;
				},
				remove: async ({ conversation, caller }, ctx) => {
					if (busy !== undefined && kept.value.value.conversation === conversation) throw goesOn();
					if (!isTalkId(conversation)) throw noTalk();
					await checkCaller(caller);
					try {
						await removeTalk(reachable(), conversation, AbortSignal.timeout(20_000));
					} catch (error) {
						if (codeOf(error) === "GESPRAECH_BESCHAEFTIGT") throw goesOn();
						if (codeOf(error) !== "GESPRAECH_UNBEKANNT") return inWords(error);
					}
					if (kept.value.value.conversation === conversation) {
						answer.set(null);
						await kept.update((now) => ({ ...now, conversation: "" }), ctx);
					}
					return null;
				},
				take: (args, ctx) => take(args, ctx),
				apply: ({ card, once, caller }, ctx) => {
					// Pressed twice it is one confirmation.
					const same = applying.get(card);
					if (same !== undefined) return same;
					const doing = apply(card, once, caller, ctx).finally(() => applying.delete(card));
					applying.set(card, doing);
					return doing;
				},
				dismiss: async ({ card }, ctx) => {
					if (!isCardId(card)) return { kind: "notWaiting", code: "gone", words: "" };
					let words = { code: "", words: "" };
					const at = reachable();
					try {
						await dismissCard(at, card, within(ctx));
					} catch (error) {
						if (!(error instanceof BackendFailure)) throw error;
						words = { code: codeOf(error) || problemOf(error), words: error.answer?.words ?? "" };
					}
					const now = await waits(at, card, life.signal).catch(() => undefined);
					if (words.code === "" || now?.state === "dismissed") return { kind: "dismissed", code: "", words: "" };
					return { kind: "refused", ...words };
				},
			};
		},
		{ linger: LINGER_MS },
	);
}

/** A question from its press to its end. `late`: the page was told that it is asked before the backend said a word. */
type Preparing = { readonly once: string; asking?: Asking; late: boolean };

/**
 * Why the values of `card` can't be saved past the draft; undefined when they can. The backend applies the card itself,
 * and reads a path more freely than the table does: it leaves out empty parts and takes an object for a whole group. So
 * only what the schema has by that very name is let through, and no program (`programs.ts`), whoever asks.
 */
function unsaveable(
	{ changes, locked }: Card,
	params: readonly Param[],
): "locked" | "program" | "notAllowed" | undefined {
	if (locked !== "") return "locked";
	if (changes.some(({ path }) => isProgramKey(path))) return "program";
	const known = changes.every(({ path, json }) => {
		const param = params.find((one) => one.path === path);
		return param !== undefined && readValue(param, typedOf(json)).ok;
	});
	return known && changes.length > 0 ? undefined : "notAllowed";
}

const answerOf = (asked: { once: string; at: string; by: string; conversation: string }): Answer => ({
	...asked,
	...{ question: "", subject: "", free: false, parts: [], cost: null, stopping: false, end: "" },
	...{ code: "", words: "", stored: false },
});

const goesOn = () =>
	invalid("args", "tile-compile: the conversation is being answered", { message: aiMessages.message("goesOn") });
const noTalk = () =>
	invalid("args", "tile-compile: there is no such conversation", { message: aiMessages.message("noTalk") });

export function reachableAt(address: string | undefined): string {
	if (address !== undefined) return address;
	throw invalid("args", "tile-compile: there is no backend to ask", { message: aiMessages.message("noBackend") });
}

/** A failure of the backend as a refusal a person can read. */
export function inWords(error: unknown): never {
	if (!(error instanceof BackendFailure)) throw error;
	const code = codeOf(error) || problemOf(error);
	throw invalid("args", error.message, { message: aiMessages.message("failed", code, error.answer?.words ?? "") });
}

const LAST = 120;
function briefOf({ state }: Reach, setup: Setup | null, usage: Usage | null, talk: Talk, answer: Answer | null): Brief {
	const subjects: Record<string, { form: string; at: string }> = {};
	for (const { subject: form, at } of talk.entries) if (form !== "") subjects[kindOf(form)] = { form, at };
	const question = talk.entries.findLast(({ by }) => by === "person")?.parts[0];
	const last = question?.kind === "text" ? question.text : "";
	return {
		state: setup === null && state === "ready" ? "reading" : state,
		mode: setup?.mode ?? "off",
		conversation: talk.id,
		spent: usage?.spent ?? 0,
		budget: usage?.budget ?? null,
		going: answer !== null && answer.end === "",
		last: last.length > LAST ? `${last.slice(0, LAST)} …` : last,
		subjects,
		waiting: talk.cards.filter(({ state }) => state === "waiting").length,
		proposal: talk.cards.findLast(({ tool }) => tool === CONFIG_TOOL)?.title ?? "",
	};
}
