// Resuming and stopping runs, for everyone at a table: one start at a time in the whole Pi, each sent once and written
// down before it is, so that a restart finds what became of it. Nothing is sent but by a person's call.

import { resumeDiffers, type Want } from "./ai/acting.ts";
import { type Carrying, carriedBy, configOfCard } from "./ai/carried.ts";
import { defaultAddress } from "./backend/address.ts";
import { BackendFailure, isAway } from "./backend/failure.ts";
import { readConfig, readLines } from "./backend/http.ts";
import { fieldsAt, textOf } from "./backend/parse.ts";
import {
	type Active,
	cancelJob,
	findProcess,
	readActive,
	readRunVersion,
	readRunVersions,
	resumeRun,
	stopProcess,
} from "./backend/resume.ts";
import { readStatus } from "./backend/socket.ts";
import { findStart } from "./backend/start-trace.ts";
import { type Job, Traces } from "./backend/traces.ts";
import type { Entry } from "./config/resume.ts";
import { type RunRef, sameRun } from "./contract.ts";
import { messages } from "./messages.ts";
import { AddressValue, ControlValue, ProgramsValue, TableControl, TableDesk, TableFeed } from "./own.server.ts";
import { planResume, type Table, type Wanted } from "./resume.ts";
import type { Attempt, Plan, Released, Started, StopLook, Stopped, Stopping, Unclear } from "./run-control.ts";
import { during, seerOf } from "./see-through.ts";
import { backendOf, sendOnce, startOf } from "./send-once.ts";
import { type Ctx, type FacetHost, invalid, type PiRoamPrincipal } from "./shell/objects.ts";
import { claimOf, Holds, inTurn, keeperOf, LOST_MS } from "./shell/orders.ts";
import { checkCaller } from "./shell/rights.ts";
import { createHash } from "./shell/runtime.ts";
import { ServerRuntime } from "./shell/serve.ts";
import { sleep } from "./sleep.ts";
import { writersInto } from "./writers.ts";

const LINGER_MS = 10_000;

/** Between two looks for a resume or a stop whose answer didn't come. */
const LOOK_MS = 3000;
/** The backend notes times to the second. */
const SECOND_MS = 2000;

type CardWanted = {
	readonly address: string;
	readonly id: string | undefined;
	readonly run: RunRef;
	readonly plan?: Plan;
	readonly text?: string | undefined;
};

export function serveControl(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TableControl,
		({ table }, self) => {
			const address = AddressValue.at(self, table);
			const control = ControlValue.at(self, table);
			const confirmed = ProgramsValue.at(self, table);
			const feed = self.get(TableFeed, { table });
			const desk = self.get(TableDesk, { table });
			const store = self.get(Holds, {});
			const holds = keeperOf(store);
			const seeThrough = seerOf(self.registry(ServerRuntime), (root) => root.get(TableControl, { table }));
			// The object's own context: what was sent is seen through also when the page closes.
			let live: Ctx<PiRoamPrincipal> | undefined;
			let wake: () => void = () => {};
			/** What this very process is sending: nobody else has to look for it. */
			const sending = new Set<string>();

			const reachable = (): string => {
				const at = address.value.value || defaultAddress();
				if (at !== undefined) return at;
				throw invalid("args", "tile-compile: there is no backend to ask", {
					message: messages.message("noBackend"),
				});
			};
			const own = (): Ctx<PiRoamPrincipal> => {
				if (live !== undefined) return live;
				throw invalid("args", "tile-compile: the table isn't ready yet", {
					message: messages.message("noBackend"),
				});
			};
			const within = (ctx: Ctx<PiRoamPrincipal>) => ctx.abortSignal ?? AbortSignal.timeout(180_000);

			/** A read whose failure the page shows in words. */
			async function read<T>(act: () => Promise<T>): Promise<T> {
				try {
					return await act();
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					throw invalid("args", "tile-compile: the run's config can't be read", {
						message: messages.message("valuesNotRead"),
					});
				}
			}

			async function tableNow(ctx: Ctx<PiRoamPrincipal>): Promise<Table> {
				const { params } = await desk.catalog(ctx);
				const at = reachable();
				return {
					address: at,
					// Its job isn't there yet while the answer is out.
					onTheirWay: (await holds.openAt(at, ctx))
						.filter(({ computes }) => computes)
						.map(({ run, what }) => run || what),
					monitor: feed.monitor.value,
					protocol: feed.protocol.value,
					runs: feed.runs.value,
					draft: desk.draft.value,
					saved: desk.config.value.values,
					params: new Map(params.map((param) => [param.path, param])),
					confirmed: confirmed.value.value,
				};
			}
			async function look(wanted: Wanted, ctx: Ctx<PiRoamPrincipal>) {
				const table = await tableNow(ctx);
				const looked = await besideTools(await planResume(table, wanted, within(ctx)), table.address, ctx);
				const held = await heldFor(table.address, wanted.run.dir, ctx);
				if (held.length === 0) return { ...looked, address: table.address };
				// Each is asked: the question starts its time where none runs.
				const late = (await areLate(held, ctx)) ? "late" : "";
				const obstacles = [...looked.plan.obstacles, { code: "unclear" as const, what: late, words: "" }];
				const plan: Plan = { ...looked.plan, kind: "blocked", token: "", obstacles };
				return { ...looked, plan, address: table.address };
			}

			/** `looked` with the tools and editors that write into the run's folder. When nobody can say, nothing may be resumed. */
			async function besideTools<T extends { readonly plan: Plan }>(
				looked: T,
				address: string,
				ctx: Ctx<PiRoamPrincipal>,
			) {
				const { plan } = looked;
				if (plan.kind === "failed") return looked;
				try {
					const asking = { address, holds: store, signal: within(ctx) };
					// An editor's session that writes nothing now keeps no resume back: its steps outlast it.
					const others = (await writersInto(plan.run.dir, asking, ctx)).filter(
						({ by, state }) => by !== "run" && state !== "idle",
					);
					if (others.length === 0) return looked;
					const against = others.map(({ by, state, path }) => ({
						code:
							by === "editor"
								? ("editorWrites" as const)
								: state === "open"
									? ("toolMayWrite" as const)
									: ("toolWrites" as const),
						...{ what: path, words: "" },
					}));
					const obstacles = [...plan.obstacles, ...against];
					return { ...looked, plan: { ...plan, kind: "blocked" as const, token: "", obstacles } };
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return { ...looked, plan: { ...plan, kind: "failed" as const, token: "" } };
				}
			}

			const setResume = (resume: Attempt) => control.update((now) => ({ ...now, resume }), own());
			const setStop = (stop: Stopping) => control.update((now) => ({ ...now, stop }), own());
			/** Has the feed look at the run now, not with its next list. */
			const follow = () => {
				wake();
				if (live !== undefined) void feed.askAgain(live).catch(() => {});
			};

			/** Notes a resume and what it holds, all but sends it: answers why it isn't to be, or what sends it. */
			async function begin(
				wanted: Wanted & { token: string; besideRun: boolean; card?: string; caller: string },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<() => Promise<Started>> {
				const answer = (kind: Started["kind"]) => async (): Promise<Started> => ({ kind, words: "" });
				const { plan, yaml, address: at } = await look(wanted, ctx);
				const { run, from } = plan;
				if (plan.kind !== "ready" || from === null) return answer("blocked");
				if (plan.token !== wanted.token) return answer("moved");
				if (plan.others.length > 0 && !wanted.besideRun) return answer("beside");
				const used = await cardFor("resume", { address: at, id: wanted.card, run, plan, text: wanted.text }, ctx);
				if ("no" in used) return async () => ({ kind: "card", words: "", card: used.no });
				const { carrying } = used;
				// Asked for again: the look took its time, and the right may be gone.
				await checkCaller(wanted.caller);
				const attempt: Attempt = {
					...{ run, address: at, from, at: new Date().toISOString() },
					...{ state: "sending", job: "", words: "" },
				};
				// Written down first: should the Pi stop now, the next one looks for it instead of anyone sending it again.
				sending.add(attempt.at);
				try {
					await holds.mark(run.dir, own(), { address: at, at: attempt.at, run: run.id });
					await carrying.hold(own());
					await setResume(attempt);
					// Whoever left before it was sent didn't want it.
					if (ctx.abortSignal?.aborted === true) {
						await holds.close(run.dir, own(), attempt.at);
						await carrying.drop(own());
						sending.delete(attempt.at);
						await setResume({ ...attempt, state: "refused" });
						return answer("moved");
					}
				} catch (error) {
					await holds.close(run.dir, own(), attempt.at);
					await carrying.drop(own());
					sending.delete(attempt.at);
					throw error;
				}
				return () => during(sending, attempt.at, () => send(attempt, from, yaml, carrying), follow);
			}

			/** Sends `attempt` once, and notes what came of it. */
			async function send(attempt: Attempt, from: Entry, yaml: string | null, carrying: Carrying): Promise<Started> {
				const { run, address: at } = attempt;
				// Not the caller's signal: once sent it is seen through.
				const sent = await sendOnce(() =>
					resumeRun(at, run, from, yaml, AbortSignal.timeout(120_000), claimOf(run.dir)),
				);
				if (sent.kind === "unclear") await holds.lost(run.dir, own());
				else await holds.close(run.dir, own(), attempt.at);
				const state = sent.kind === "done" ? "started" : sent.kind;
				const kind = sent.kind === "refused" ? (sent.busy ?? state) : state;
				const job = sent.kind === "done" ? sent.value : "";
				const words = sent.kind === "refused" ? sent.words : "";
				await setResume({ ...attempt, state, job, words });
				return { kind, words, ...(await afterSending(carrying, sent.kind)) };
			}

			/** The card `id` something is about to be sent for, or why it can't be. */
			const cardFor = (
				kind: "resume" | "stop",
				{ address, id = "", run, plan, text }: CardWanted,
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const differs = (want: Want, isIts: boolean) =>
					want.kind === "resume" && plan !== undefined && resumeDiffers(want, plan, isIts).length > 0;
				const asked = { address, id, kind, run, runs: feed.runs.value, text, differs };
				return carriedBy(holds, asked, ctx, within(ctx));
			};
			/** Only a no leaves the card as it was: without an answer it may have been carried out. */
			async function afterSending(carrying: Carrying, went: "done" | "refused" | "unclear") {
				if (went !== "refused") return carrying.spend(own());
				await carrying.drop(own());
				return {};
			}

			async function lookStop(at: string, run: RunRef, signal: AbortSignal): Promise<StopLook> {
				const none: StopLook = { kind: "none", job: "", type: "", waiting: 0 };
				let active: Active[];
				try {
					// What was cancelled already needs no stop.
					active = (await readActive(at, run, signal)).filter(({ ending }) => !ending);
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return { ...none, kind: "failed" };
				}
				const mine = active.filter(({ own }) => own);
				// Of a queue its own job does the computing; the queue's knows what waits.
				const computing = mine.filter(({ type }) => type !== "run_queue");
				if (computing.length > 1 || (computing.length === 0 && mine.length > 1))
					return { ...none, kind: "several" };
				const job = computing[0] ?? mine[0];
				// A job of the run's id that names no folder of this run may be anyone's.
				if (job === undefined) {
					if (active.some(({ alike }) => alike)) return { ...none, kind: "shared" };
					try {
						const pid = await processOf(at, run, signal);
						return pid === "" ? none : { ...none, kind: "ready", job: pid, type: "process" };
					} catch (error) {
						if (!(error instanceof BackendFailure)) throw error;
						return { ...none, kind: "failed" };
					}
				}
				const waiting = Math.max(0, ...mine.map(({ waiting }) => waiting));
				return { kind: "ready", job: job.id, type: job.type, waiting };
			}

			async function stop(
				{ run: { id, dir }, job, card, caller }: { run: RunRef; job: string; card?: string; caller: string },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Stopped> {
				const run = { id, dir };
				const answer = (kind: Stopped["kind"], words = ""): Stopped => ({ kind, words });
				// Read once: what the job was looked up at is what it is ended at.
				const at = reachable();
				const looked = await lookStop(at, run, within(ctx));
				if (looked.kind === "failed") return answer("refused");
				if (looked.kind !== "ready") return answer(looked.kind);
				if (looked.job !== job) return answer("moved");
				const used = await cardFor("stop", { address: at, id: card, run }, ctx);
				if ("no" in used) return { kind: "card", words: "", card: used.no };
				const { carrying } = used;
				await checkCaller(caller);
				if (reachable() !== at) return answer("moved");
				const stopping: Stopping = {
					run,
					address: at,
					job,
					at: new Date().toISOString(),
					state: "sending",
					words: "",
				};
				const send = async (): Promise<Stopped> => {
					await setStop(stopping);
					await carrying.hold(own());
					if (reachable() !== at) {
						await carrying.drop(own());
						await setStop({ ...stopping, state: "refused" });
						return answer("moved");
					}
					const sent = await sendOnce(() => {
						const signal = AbortSignal.timeout(30_000);
						return looked.type === "process" ? stopProcess(at, run, signal) : cancelJob(at, job, signal);
					});
					const kind = sent.kind === "done" ? "requested" : sent.kind;
					const words = sent.kind === "refused" ? sent.words : "";
					await setStop({ ...stopping, state: kind, words });
					const isOfTwo = sent.kind === "refused" && sent.busy === "twoFolders";
					return { ...answer(isOfTwo ? "twoFolders" : kind, words), ...(await afterSending(carrying, sent.kind)) };
				};
				return during(sending, stopping.at, send, follow);
			}

			self.onLive(async (ctx) => {
				const signal = ctx.abortSignal ?? new AbortController().signal;
				live = ctx;
				while (!signal.aborted) {
					const at = address.value.value || defaultAddress();
					if (at !== undefined) await settle(at, signal).catch(() => {});
					const { resume, stop } = control.value.value;
					const waits = [resume, stop].some((one) => one?.state === "unclear" || one?.state === "sending");
					await sleep(waits ? LOOK_MS : 60_000, signal, (now) => {
						wake = now;
					});
				}
			});

			/** Looks for what was sent without an answer: in what the backend was asked, and in its jobs. */
			/** `now`: the table's backend, for what was noted without one. */
			async function settle(now: string, signal: AbortSignal): Promise<void> {
				const { resume, stop } = control.value.value;
				const isLost = (one: Attempt | Stopping | null): one is Attempt & Stopping =>
					one !== null && !sending.has(one.at) && (one.state === "unclear" || one.state === "sending");
				// Also one given up on is looked for as long as its folder is held for it.
				const open = resume === null ? undefined : await holds.openOf(resume.run.dir, own());
				const mine = open !== undefined && open.at === resume?.at;
				if (resume !== null && (isLost(resume) || (resume.state === "notFound" && mine))) {
					const { dir } = resume.run;
					// Someone else freed it, or the folder is held for a later one by now.
					if (!mine) {
						await setResume({ ...resume, state: "notFound" });
						follow();
					} else {
						// Starts the time where none runs.
						const late = await holds.isLate(dir, own());
						const job = await findResume(resume.address || open.address || now, resume, signal);
						if (job !== "") {
							await setResume({ ...resume, state: "started", job });
							await holds.close(dir, own(), resume.at);
							follow();
						} else if (resume.state !== "notFound" && late) {
							// Its folder stays held: only a person frees it.
							await setResume({ ...resume, state: "notFound" });
							follow();
						}
					}
				}
				if (isLost(stop)) {
					const active = await readActive(stop.address || now, stop.run, signal);
					const goesOn =
						active.some(({ id, ending }) => id === stop.job && !ending) ||
						(isProcess(stop.job) && (await processOf(stop.address || now, stop.run, signal)) === stop.job);
					const lost = goesOn && Date.now() - Date.parse(stop.at) > LOST_MS;
					if (!goesOn || lost) {
						await setStop({ ...stop, state: goesOn ? "notFound" : "requested" });
						follow();
					}
				}
			}

			/** What is held that speaks against a resume in `dir`: its own, and a new run whose folder nobody knows. */
			async function heldFor(address: string, dir: string, ctx: Ctx<PiRoamPrincipal>): Promise<string[]> {
				const held: string[] = [];
				for (const what of [dir, startOf(address)]) if (await holds.isOpen(what, ctx)) held.push(what);
				return held;
			}
			/** Whether all of `held` is left to a person. Each is asked: the question starts its time where none runs. */
			async function areLate(held: readonly string[], ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
				let all = true;
				for (const what of held) all = (await holds.isLate(what, ctx)) && all;
				return all;
			}

			/** What is shown of the holds against `run` at the backend `at`, and which holds that is of. */
			async function lookUnclear(
				run: RunRef,
				at: string,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<{ readonly known: Unclear; readonly held: readonly (readonly [what: string, at: string])[] }> {
				const signal = within(ctx);
				const nothing = { token: "", at: "", run: "", gone: "", jobs: [], events: [], log: null };
				const held = await heldFor(at, run.dir, ctx);
				const only = (kind: Unclear["kind"]) => ({ known: { ...nothing, kind }, held: [] });
				if (held.length === 0) return only("none");
				// A new run that did begin holds nothing back any more, whoever sent it and however long ago.
				const started = await holds.openOf(startOf(at), ctx);
				if (started !== undefined && started.run !== "") {
					const job = await findStart({ id: started.run, address: started.address || at }, signal).catch(
						(error) => {
							if (error instanceof BackendFailure) return "";
							throw error;
						},
					);
					if (job !== "") {
						await holds.close(startOf(at), ctx, started.at);
						return { known: { ...nothing, kind: "begun", at: started.at, run: started.run }, held: [] };
					}
				}
				if (!(await areLate(held, ctx))) return only("waiting");
				try {
					const kept = await Promise.all(held.map((what) => holds.openOf(what, ctx)));
					// Where each was sent, not where the table asks by now.
					const sentTo = [...new Set(kept.map((one) => one?.address || at))];
					let gone = "";
					let read: Awaited<ReturnType<typeof evidenceAt>>;
					try {
						read = await evidenceAt(sentTo, run, signal);
					} catch (error) {
						// A backend that moved (a new port) is never back: what the table asks now is all there is to go by.
						const old = sentTo.find((one) => backendOf(one) !== backendOf(at));
						if (!isAway(error) || signal.aborted || old === undefined) throw error;
						gone = old;
						read = await evidenceAt([at], run, signal);
					}
					const { active, asked, lines } = read;
					const jobs = active.map(({ id, type, run }) => ({ id, type, run }));
					const events = asked
						.filter((one) => one.run === run.id || one.dir === run.dir)
						.slice(-5)
						.map(({ at, kind, job }) => ({ at, kind, job }));
					const shown = {
						at: kept[0]?.at ?? "",
						run: kept[0]?.run || run.id,
						gone,
						jobs,
						events,
						log: lastEntry(lines),
					};
					const each = held.map((what, n) => [what, kept[n]?.at ?? ""] as const);
					const stands = JSON.stringify([sentTo, run, each, shown]);
					const token = createHash("sha256").update(stands).digest("base64url");
					// A job of this run, or one that can't be told apart from it, may be the very one sent.
					const goesOn =
						active.some(({ own, alike }) => own || alike) || (held.includes(startOf(at)) && jobs.length > 0);
					return { known: { ...shown, token, kind: goesOn ? "active" : "ready" }, held: each };
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return only("failed");
				}
			}

			async function release(
				{ run: { id, dir }, token, gone, caller }: { run: RunRef; token: string; gone: boolean; caller: string },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Released> {
				const run = { id, dir };
				const { known, held } = await lookUnclear(run, reachable(), ctx);
				if (known.kind !== "ready") return { kind: known.kind };
				// Without the word for it, what was sent to a backend that is gone stays held.
				if (known.token !== token || (known.gone !== "" && !gone)) return { kind: "moved" };
				await checkCaller(caller);
				for (const [what, at] of held) await holds.close(what, ctx, at);
				const { resume } = control.value.value;
				if (resume !== null && sameRun(resume.run, run) && ["sending", "unclear"].includes(resume.state)) {
					await setResume({ ...resume, state: "notFound" });
				}
				follow();
				return { kind: "released" };
			}

			return {
				control: self.derive([control.value], ([value]) => value),
				plan: async (wanted, ctx) => (await look(wanted, ctx)).plan,
				// In turn only up to where it is held: from there on nobody else sends it, and others needn't wait for its answer.
				start: (wanted, ctx) => seeThrough(async () => (await inTurn("start", () => begin(wanted, ctx)))()),
				versions: async ({ run }, ctx) => read(() => readRunVersions(reachable(), run, within(ctx))),
				config: async ({ run, version }, ctx) =>
					read(() =>
						version === null
							? readConfig(reachable(), run, within(ctx))
							: readRunVersion(reachable(), run, version, within(ctx)),
					),
				cardConfig: async ({ card, run }, ctx) => read(() => configOfCard(reachable(), card, run, within(ctx))),
				lookStop: async ({ run }, ctx) => lookStop(reachable(), run, within(ctx)),
				stop: (args, ctx) => seeThrough(() => inTurn("stop", () => stop(args, ctx))),
				lookUnclear: async ({ run }, ctx) => (await lookUnclear(run, reachable(), ctx)).known,
				// In turn with the starts: nothing may be sent while it is freed.
				free: (args, ctx) => inTurn("start", () => release(args, ctx)),
			};
		},
		{ linger: LINGER_MS },
	);
}

/** Stands for a process in the place of a job. */
const PROCESS = "process ";
const isProcess = (job: string) => job.startsWith(PROCESS);
/** The process that computes `run` without a job, `""` without one. Asked for only when the run's log goes on. */
async function processOf(address: string, run: RunRef, signal: AbortSignal): Promise<string> {
	const { status } = await readStatus(address, run, signal);
	if (status !== "running" && status !== "pending") return "";
	const pid = await findProcess(address, run, signal);
	return pid === undefined ? "" : `${PROCESS}${pid}`;
}

/** What the backends `sentTo` know of `run`: their jobs and requests, and the run's log. */
async function evidenceAt(sentTo: readonly string[], run: RunRef, signal: AbortSignal) {
	const [active, asked, lines] = await Promise.all([
		Promise.all(sentTo.map((to) => readActive(to, run, signal))).then((all) => all.flat()),
		Promise.all(sentTo.map((to) => new Traces(to).asked(signal))).then((all) => all.flat()),
		// The run's log is in its folder; a backend that doesn't know the folder has none to tell.
		readLines(sentTo[0]!, run, 5, signal).catch((error: unknown) => {
			if (error instanceof BackendFailure && error.answer !== undefined) return [];
			throw error;
		}),
	]);
	return { active, asked, lines };
}

/** The last entry among `lines` that reads as one; the very last may be half written. */
function lastEntry(lines: readonly string[]): Unclear["log"] {
	for (const line of lines.toReversed()) {
		try {
			const event = fieldsAt(JSON.parse(line));
			const type = textOf(event.type, 80);
			if (type !== "") return { at: textOf(event.ts, 40), type, phase: textOf(event.phase_name ?? event.phase, 80) };
		} catch {}
	}
	return null;
}

/** The job of a resume of the run that began since `attempt` was sent, `""` without one. Rejects when nobody can say. */
async function findResume(address: string, { run, at }: Attempt, signal: AbortSignal): Promise<string> {
	const since = Date.parse(at) - SECOND_MS;
	const traces = new Traces(address);
	const asked = await traces.asked(signal);
	const owned = await traces.owned(asked, run, signal);
	const event = asked.findLast(
		(one) =>
			one.kind === "resume" && one.run === run.id && Date.parse(one.at) >= since && owned.get(one.job) !== false,
	);
	if (event !== undefined) return event.job;
	const found: Job | "none" | "unread" = await traces.job(run, { began: [], stops: [] }, signal);
	if (found === "unread") throw new BackendFailure("refused", "the backend can't tell its jobs");
	return found !== "none" && found.fromPhase !== "" && Date.parse(found.startedAt) >= since ? found.id : "";
}
