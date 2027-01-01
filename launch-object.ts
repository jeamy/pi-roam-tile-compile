// New runs, queues, reports, deletions and allowed folders, for everyone at a table. As with a resume, one start at a
// time in the whole Pi, each sent once and written down before it is; what gets no answer is looked for and never sent
// again. Each goes to the one backend it was looked up at, and is followed there, whatever the table is set to since.
// Nothing is sent but by a person's call.

import { startDiffers, type Want } from "./ai/acting.ts";
import { type Carrying, carriedBy } from "./ai/carried.ts";
import { defaultAddress } from "./backend/address.ts";
import { BackendFailure } from "./backend/failure.ts";
import {
	deleteRun,
	grantRoot,
	lookInto,
	makeReport,
	readGoingOn,
	readJob,
	readJobs,
	resolveBlocked,
	startRun,
} from "./backend/launch.ts";
import { type Fields, fieldsAt, listOf, textOf } from "./backend/parse.ts";
import { cancelJob } from "./backend/resume.ts";
import { findStart } from "./backend/start-trace.ts";
import { unseenOf } from "./busy-messages.ts";
import { grantRefusal, tidied } from "./config/folders.ts";
import { queueIds, runId } from "./config/run-names.ts";
import type { RunRef } from "./contract.ts";
import { sameRun } from "./contract.ts";
import { leftOf, lookAtRun } from "./deletion.ts";
import {
	type Deleted,
	type DeleteLook,
	type Deletion,
	type Granted,
	type GrantLook,
	type Launch,
	type Launches,
	NO_LAUNCHES,
	type QueueItem,
	type QueueStopped,
	type Report,
	type Reported,
	type StartObstacle,
	type StartPlan,
} from "./launch.ts";
import { messages } from "./messages.ts";
import {
	AddressValue,
	ChoiceValue,
	DraftValue,
	LaunchValue,
	LightsValue,
	ProgramsValue,
	ScanValue,
	TableDesk,
	TableFeed,
	TableLaunch,
} from "./own.server.ts";
import type { Started } from "./run-control.ts";
import { keyOf } from "./run-key.ts";
import { during, seerOf } from "./see-through.ts";
import { backendOf, NOTHING_DELETED, sendOnce, startOf } from "./send-once.ts";
import { type Ctx, type FacetHost, invalid, type PiRoamPrincipal } from "./shell/objects.ts";
import { claimOf, Holds, inTurn, keeperOf, LOST_MS } from "./shell/orders.ts";
import { checkCaller } from "./shell/rights.ts";
import { createHash } from "./shell/runtime.ts";
import { ServerRuntime } from "./shell/serve.ts";
import { sleep } from "./sleep.ts";
import { planStart, type StartWanted } from "./start-plan.ts";
import { type Writer, writersInto } from "./writers.ts";

const LINGER_MS = 10_000;
/** Between two looks at what goes on or got no answer. */
const LOOK_MS = 3000;
/** The backend notes times to the second. */
const SECOND_MS = 2000;

/** The ids given in this process: two starts within a second would get the same. */
const given = new Set<string>();

type At = Ctx<PiRoamPrincipal>;

export function serveLaunch(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TableLaunch,
		({ table }, self) => {
			const address = AddressValue.at(self, table);
			const lights = LightsValue.at(self, table);
			const scan = ScanValue.at(self, table);
			const draft = DraftValue.at(self, table);
			const choice = ChoiceValue.at(self, table);
			const kept = LaunchValue.at(self, table);
			const confirmed = ProgramsValue.at(self, table);
			const feed = self.get(TableFeed, { table });
			const desk = self.get(TableDesk, { table });
			const store = self.get(Holds, {});
			const holds = keeperOf(store);
			const seeThrough = seerOf(self.registry(ServerRuntime), (root) => root.get(TableLaunch, { table }));
			// The object's own context: what was sent is seen through also when the page closes.
			let live: At | undefined;
			let wake: () => void = () => {};
			/** What this very process is sending: nobody else has to look for it. */
			const sending = new Set<string>();
			const inputs = new Map<string, string>();
			/** What was missing in the last archive of a run, by its backend and the run: only that may be agreed to. */
			const agreed = new Map<string, string>();

			const notReady = () =>
				invalid("args", "tile-compile: there is no backend to ask", { message: messages.message("noBackend") });
			const addressNow = () => address.value.value || defaultAddress();
			const reachable = (): string => {
				const at = addressNow();
				if (at === undefined) throw notReady();
				return at;
			};
			/** Whether the table is still set to the backend `at`. */
			const isAt = (at: string): boolean => backendOf(addressNow() ?? "") === backendOf(at);
			const own = (): At => {
				if (live === undefined) throw notReady();
				return live;
			};
			const within = (ctx: At) => ctx.abortSignal ?? AbortSignal.timeout(180_000);
			const sentTo = (at: string): Launches => kept.value.value[backendOf(at)] ?? NO_LAUNCHES;
			const update = (at: string, act: (now: Launches) => Partial<Launches>) =>
				kept.update((all) => {
					const now = all[backendOf(at)] ?? NO_LAUNCHES;
					return { ...all, [backendOf(at)]: { ...now, ...act(now) } };
				}, own());
			const setLaunch = (launch: Launch) => update(launch.address, () => ({ launch }));
			const setReport = (report: Report) => update(report.address, () => ({ report }));
			const setDeletion = (deletion: Deletion) => update(deletion.address, () => ({ deletion }));
			/** Has the feed look now, not with its next list. */
			const follow = () => {
				wake();
				if (live !== undefined) void feed.askAgain(live).catch(() => {});
			};
			/** Shows a run at the table, if it still is at its backend. `after`: only while it shows the queue's run before. */
			async function watch(at: string, run: RunRef, after?: string) {
				if (!isAt(at)) return;
				await choice.update((now) => {
					if (after !== undefined && now.watched?.id !== after) return now;
					return { ...now, watched: run };
				}, own());
			}

			async function look(wanted: StartWanted, ctx: At) {
				const at = reachable();
				const { params } = await desk.catalog(ctx);
				const { queue } = sentTo(at);
				const looked = await planStart(
					{
						address: at,
						lights: lights.value.value,
						scan: scan.value.value.scan,
						draft: draft.value.value,
						params: new Map(params.map((param) => [param.path, param])),
						runs: feed.runs.value,
						inputs,
						confirmed: confirmed.value.value,
						queueRuns: queue !== null && goesOn(queue),
					},
					wanted,
					within(ctx),
				);
				const held = await heldAt(at, ctx);
				if (looked.plan.kind === "failed" || held === null) return { ...looked, at };
				const obstacles = [...looked.plan.obstacles, { code: "unclear" as const, what: "" }];
				return { ...looked, at, plan: { ...looked.plan, kind: "blocked" as const, token: "", held, obstacles } };
			}

			/** What was sent to `at` without an answer and may still begin: its run, by which a person can free it. */
			async function heldAt(at: string, ctx: At): Promise<StartPlan["held"]> {
				// Whatever it was, a resume or a deletion too, and whether or not the list has its run.
				const [open] = await holds.openAt(at, ctx);
				if (open === undefined) {
					// One noted under another name of this backend is told by its folder.
					for (const { id, dir } of feed.runs.value) if (await holds.isOpen(dir, ctx)) return { id, dir };
					return null;
				}
				if (open.what !== startOf(at)) return { id: open.run || open.what, dir: open.what };
				const { launch } = sentTo(at);
				const dir = launch?.at === open.at && launch.runsDir !== "" ? folderOf(launch.runsDir, launch.id) : "?";
				return { id: open.run || "?", dir };
			}

			/** Notes a start and what it holds, all but sends it: answers why it isn't to be, or what sends it. */
			async function beginStart(
				wanted: StartWanted & { token: string; besideRun: boolean; card?: string; caller: string },
				ctx: At,
			): Promise<() => Promise<Started>> {
				const answer = (kind: Started["kind"]) => async (): Promise<Started> => ({ kind, words: "" });
				const { plan, start, at } = await look(wanted, ctx);
				if (plan.kind !== "ready") return answer("blocked");
				if (plan.token !== wanted.token) return answer("moved");
				if (plan.others.length > 0 && !wanted.besideRun) return answer("beside");
				let root = runId(plan.name, new Date());
				for (let n = 2; given.has(root); n += 1) root = `${runId(plan.name, new Date())}-${n}`;
				given.add(root);
				const { queue, items } = start;
				const filters = items.map(({ filter }) => filter);
				const ids = queue ? queueIds(root, filters) : [root];
				const launch: Launch = {
					...{ id: ids[0]!, address: at, at: new Date().toISOString(), queue },
					...{ state: "sending", job: "", words: "", runsDir: plan.runsDir },
					items: queue
						? plan.items.map(({ filter }, n) => ({ filter, run: ids[n]!, state: "pending", error: "" }))
						: [],
					...{ queueState: "", stop: "", stopWords: "" },
				};
				const differs = (want: Want, isIts: boolean) =>
					want.kind === "start" && startDiffers(want, plan, isIts).length > 0;
				const card = {
					address: at,
					id: wanted.card ?? "",
					kind: "start" as const,
					differs,
					text: wanted.config === "text" ? wanted.text : undefined,
				};
				const used = await carriedBy(holds, card, ctx, within(ctx));
				if ("no" in used) return async () => ({ kind: "card", words: "", card: used.no });
				const { carrying } = used;
				// Asked for again: the look took its time, and the right may be gone.
				await checkCaller(wanted.caller);
				// A raw stack may have been given the very folder.
				for (const id of plan.runsDir === "" ? [] : ids) {
					const asking = { address: at, holds: store, signal: within(ctx) };
					if ((await writersInto(folderOf(plan.runsDir, id), asking, ctx)).length > 0) return answer("blocked");
				}
				if (!isAt(at)) return answer("moved");
				const key = startOf(at);
				sending.add(launch.at);
				const drop = async () => {
					sending.delete(launch.at);
					await holds.close(key, own(), launch.at);
					await carrying.drop(own());
				};
				try {
					// Written down first: should the Pi stop now, the next one looks for it instead of anyone sending it again.
					await holds.mark(key, own(), { address: at, at: launch.at, run: launch.id });
					await carrying.hold(own());
					await setLaunch(launch);
					// Whoever left before it was sent didn't want it.
					if (ctx.abortSignal?.aborted === true) {
						await drop();
						await setLaunch({ ...launch, state: "refused" });
						return answer("moved");
					}
				} catch (error) {
					await drop();
					throw error;
				}
				return () => during(sending, launch.at, () => sendStart(launch, { ...start, id: root }, carrying), follow);
			}

			/** Sends `launch` once, and notes what came of it. */
			async function sendStart(
				launch: Launch,
				order: Parameters<typeof startRun>[1],
				carrying: Carrying,
			): Promise<Started> {
				const at = launch.address;
				const key = startOf(at);
				// Not the caller's signal: once sent it is seen through.
				let against: StartObstacle | undefined;
				const sent = await sendOnce(() =>
					startRun(at, order, AbortSignal.timeout(120_000), claimOf(key)).catch((error: unknown) => {
						against = againstOf(error);
						throw error;
					}),
				);
				if (sent.kind === "unclear") await holds.lost(key, own());
				else await holds.close(key, own(), launch.at);
				const words = sent.kind === "refused" ? sent.words : "";
				if (sent.kind === "done") await began(launch, sent.value);
				else await setLaunch({ ...launch, state: sent.kind, words });
				if (sent.kind === "refused") {
					await carrying.drop(own());
					return { kind: sent.busy ?? "refused", words, ...(against === undefined ? {} : { against }) };
				}
				const spent = await carrying.spend(own());
				const run = sent.kind === "done" ? sent.value.run : launch.id;
				const kind = sent.kind === "done" ? "started" : "unclear";
				return { kind, words, ...spent, ...(spent.card === undefined ? {} : { run }) };
			}

			/** Notes that `launch` began as `job`, and shows its run. */
			async function began(
				launch: Launch,
				{ job, run, dir }: { job: string; run: string; dir: string },
			): Promise<void> {
				const at = launch.address;
				const answer = await readJob(at, job, AbortSignal.timeout(20_000)).catch(() => undefined);
				const told = dir.endsWith(`/${run}`) ? dir.slice(0, -run.length - 1) : "";
				const runsDir = told || textOf(fieldsAt(answer?.data).runs_dir, 4096) || launch.runsDir;
				const now: Launch = {
					...launch,
					...{ id: run, state: "started", job, runsDir },
					queueState: launch.queue ? "running" : "",
				};
				const known = answer === undefined ? now : queueNow(now, answer);
				await update(at, () => ({ launch: known, ...(launch.queue ? { queue: known } : {}) }));
				if (runsDir !== "") await watch(at, { id: run, dir: folderOf(runsDir, run) });
			}

			async function stopQueue({ job, caller }: { job: string; caller: string }, ctx: At): Promise<QueueStopped> {
				const none = { kind: "none" as const, words: "" };
				const { queue } = sentTo(reachable());
				if (queue === null || queue.job !== job || queue.queueState !== "running") return none;
				if (queue.stop === "sending" || queue.stop === "requested") return { kind: "requested", words: "" };
				// Its own backend: another one may have a job of the same number.
				const at = queue.address;
				await checkCaller(caller);
				if (ctx.abortSignal?.aborted === true || !isAt(at)) return none;
				const set = (stop: Launch["stop"], stopWords = "") =>
					update(at, ({ queue }) => (queue?.job === job ? { queue: { ...queue, stop, stopWords } } : {}));
				await set("sending");
				const sent = await sendOnce(() => cancelJob(at, job, AbortSignal.timeout(30_000)));
				const kind = sent.kind === "done" ? "requested" : sent.kind;
				const words = sent.kind === "refused" ? sent.words : "";
				await set(kind, words);
				follow();
				return { kind, words };
			}

			async function report(
				{ run: { id, dir }, caller }: { run: RunRef; caller: string },
				ctx: At,
			): Promise<Reported> {
				const run = { id, dir };
				const at = reachable();
				const monitor = feed.monitor.value;
				const last = sentTo(at).report;
				const waits = last !== null && ["sending", "running", "unclear"].includes(last.state);
				// Of a run in progress it would be of half a run.
				if (waits || monitor === null || !sameRun(monitor.run, run) || monitor.state !== "ended") {
					return { kind: "active", words: "" };
				}
				try {
					const jobs = await readGoingOn(at, within(ctx));
					if (jobs.some((job) => job.run === id)) return { kind: "active", words: "" };
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return { kind: "failed", words: wordsOf(error) };
				}
				await checkCaller(caller);
				if (ctx.abortSignal?.aborted === true || !isAt(at)) return { kind: "moved", words: "" };
				const made: Report = {
					...{ run, address: at, at: new Date().toISOString(), job: "", state: "sending", words: "" },
				};
				const send = async (): Promise<Reported> => {
					await setReport(made);
					const sent = await sendOnce(() => makeReport(at, run, AbortSignal.timeout(30_000)));
					const words = sent.kind === "refused" ? sent.words : "";
					if (sent.kind === "done") await setReport({ ...made, state: "running", job: sent.value });
					else await setReport({ ...made, state: sent.kind, words });
					return { kind: sent.kind === "done" ? "started" : sent.kind, words };
				};
				return during(sending, made.at, send, wake);
			}

			/** What a deletion of `run` at `at` would be of; one that is under way or without an answer comes first. */
			async function lookDelete(at: string, run: RunRef, signal: AbortSignal): Promise<DeleteLook> {
				const looked = await lookAtRun(at, run, signal);
				const { deletion } = sentTo(at);
				const waits = deletion !== null && ["sending", "unclear"].includes(deletion.state);
				return waits || (await holds.isOpen(run.dir, own())) ? { ...looked, kind: "unclear", token: "" } : looked;
			}

			/** As `beginStart`, for a deletion. */
			async function beginRemoval(wanted: RemoveWanted, ctx: At): Promise<() => Promise<Deleted>> {
				const {
					run: { id, dir },
					typed,
					token,
					incomplete,
					caller,
				} = wanted;
				const run = { id, dir };
				const answer =
					(kind: Deleted["kind"], words = "") =>
					async () =>
						deletedAs(kind, { words });
				if (typed !== id) return answer("mistyped");
				// Read once: what is deleted is what was looked at, at the backend it was looked at.
				const at = reachable();
				const looked = await lookDelete(at, run, within(ctx));
				if (looked.kind !== "ready") return answer(looked.kind, looked.what || looked.words);
				if (looked.token !== token) return answer("moved");
				const key = `${backendOf(at)} ${keyOf(run)}`;
				if (incomplete !== "" && agreed.get(key) !== incomplete) return answer("moved");
				await checkCaller(caller);
				// The last look before it is sent, in turn with the starts: whoever comes after it sees the hold below.
				let writers: Writer[];
				try {
					writers = await writersInto(dir, { address: at, holds: store, signal: within(ctx) }, ctx);
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return answer("failed", wordsOf(error));
				}
				// For how long the process of a stopped run is waited for is `lookDelete`'s to say.
				if (writers.some(({ by, state }) => by === "run" && state !== "ending")) return answer("active");
				writers = writers.filter(({ by }) => by !== "run");
				// An editor's session too that writes nothing now: its next step would.
				if (writers.length > 0) return answer("inUse", [...new Set(writers.map(({ path }) => path))].join(", "));
				if (ctx.abortSignal?.aborted === true || !isAt(at)) return answer("moved");
				const deletion: Deletion = {
					...{ run, address: at, at: new Date().toISOString(), files: looked.files, seq: looked.seq },
					...{ dir: looked.dir, beside: looked.beside, state: "sending", words: "" },
				};
				sending.add(deletion.at);
				// Its folder is held like that of a resume: none of both may run beside the other.
				try {
					await holds.mark(dir, own(), { address: at, at: deletion.at, run: id, computes: false });
					await setDeletion(deletion);
				} catch (error) {
					sending.delete(deletion.at);
					await holds.close(dir, own(), deletion.at);
					throw error;
				}
				return () => during(sending, deletion.at, () => sendRemoval(deletion, { key, incomplete }), follow);
			}

			async function sendRemoval(
				deletion: Deletion,
				{ key, incomplete }: { key: string; incomplete: string },
			): Promise<Deleted> {
				const { address: at, run } = deletion;
				const { dir } = run;
				// Without the word for an incomplete archive first: what is missing now has to be what was agreed to.
				let went = await sendDeletion(at, run, false);
				if (went.kind === "incomplete" && incomplete !== "") {
					const now = hash(JSON.stringify(went.issues));
					went = now === incomplete ? await sendDeletion(at, run, true) : went;
				}
				agreed.delete(key);
				if (went.kind === "incomplete") {
					const token = hash(JSON.stringify(went.issues));
					agreed.set(key, token);
					went = { ...went, token };
				}
				if (went.kind === "deleted" || went.kind === "unclear") {
					const asks = { said: went.kind === "deleted", full: went.isAnswered === true };
					const left = await leftOf(deletion, asks, AbortSignal.timeout(60_000)).catch(() => undefined);
					// An answer means that it is over: then what is there stays there.
					if (left?.kind === "gone") went = deletedAs("deleted");
					// All that is listed may still be there while what isn't, such as caches, went.
					else if (left !== undefined && "what" in left) went = deletedAs("partial", { words: left.what });
					else went = deletedAs("unclear");
				}
				if (went.kind === "mounted") {
					// Its words may be others by now: what is there tells as well.
					const asks = { said: false, full: true };
					const left = await leftOf(deletion, asks, AbortSignal.timeout(60_000)).catch(() => undefined);
					if (left?.kind === "partial") went = { ...went, kind: "mountedLate" };
				}
				const { kind, words, issues, token: missing } = went;
				const isPartial = kind === "partial" || kind === "mountedLate";
				const isOther = kind === "deleted" || kind === "unclear";
				await setDeletion({ ...deletion, state: isPartial ? "partial" : isOther ? kind : "refused", words });
				if (kind === "unclear") await holds.lost(dir, own());
				else await holds.close(dir, own(), deletion.at);
				if (kind === "deleted") await forget(at, run);
				return { kind, words, issues, token: missing };
			}

			/** Takes a run that is gone out of what the table shows and compares. */
			async function forget(at: string, run: RunRef) {
				if (!isAt(at)) return;
				await choice.update(
					({ watched, compared }) => ({
						watched: sameRun(watched, run) ? null : watched,
						compared: compared.filter((one) => !sameRun(one, run)),
					}),
					own(),
				);
			}

			async function lookGrant(typed: string, signal: AbortSignal): Promise<GrantLook> {
				const path = tidied(typed.trim());
				const answer = (kind: GrantLook["kind"], more: Partial<GrantLook> = {}): GrantLook => ({
					...{ kind, path, linked: false, known: true, words: "" },
					...more,
				});
				const no = grantRefusal(path);
				if (no !== undefined) return answer(no);
				const at = reachable();
				try {
					const folder = await lookInto(at, path, signal);
					if (folder.kind === "there") return answer("already", { path: folder.path || path });
					if (folder.kind !== "denied") return answer(folder.kind);
					// It is allowed, and the system doesn't let the backend read it.
					if (folder.blocked !== true) return answer("refused", { words: "500" });
					const target = await resolveBlocked(at, path, signal);
					if (target === "") return answer("ready", { known: false });
					const linked = target !== path;
					return answer(grantRefusal(target) === undefined ? "ready" : "leads", { path: target, linked });
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return answer("refused", { words: wordsOf(error) });
				}
			}

			async function grant(
				{ path, target, caller }: { path: string; target: string; caller: string },
				ctx: At,
			): Promise<Granted> {
				const answer = (kind: Granted["kind"], at: string, words = ""): Granted => ({ kind, path: at, words });
				const at = reachable();
				const signal = within(ctx);
				const look = await lookGrant(path, signal);
				if (look.kind !== "ready") return answer(look.kind, look.path, look.words);
				if (look.path !== target) return answer("moved", look.path);
				await checkCaller(caller);
				if (ctx.abortSignal?.aborted === true || !isAt(at)) return answer("moved", look.path);
				let code = "";
				let leads = "";
				// The folder it leads to, not the link: that may lead elsewhere by the time it arrives.
				const sent = await sendOnce(async () => {
					try {
						return await grantRoot(at, target, AbortSignal.timeout(30_000));
					} catch (error) {
						code = codeOf(error);
						if (error instanceof BackendFailure) leads = textOf(error.answer?.details?.path, 4096);
						throw error;
					}
				});
				const allowed = (real: string) => answer(real === target ? "granted" : "linked", real);
				if (sent.kind === "done") return allowed(sent.value);
				if (code === "PATH_NOT_FOUND") return answer("missing", target);
				if (code === "ROOT_NOT_GRANTABLE") return answer("tooWide", leads || target);
				if (code === "NOT_A_DIRECTORY") return answer("noFolder", target);
				// All else it says so for was asked before.
				if (code === "PATH_INVALID") return answer("control", target);
				if (sent.kind === "refused") return answer("refused", target, sent.words);
				const now = await lookInto(at, target, AbortSignal.timeout(30_000)).catch(() => undefined);
				return now?.kind === "there" ? allowed(now.path || target) : answer("unclear", target);
			}

			self.onLive(async (ctx) => {
				const signal = ctx.abortSignal ?? new AbortController().signal;
				live = ctx;
				while (!signal.aborted) {
					for (const { launch, queue, report, deletion } of Object.values(kept.value.value)) {
						// One that can't be told now is no reason not to look at the others.
						for (const act of [
							() => settleLaunch(launch, signal),
							() => settleQueue(queue, signal),
							() => settleReport(report, signal),
							() => settleDeletion(deletion, signal),
						]) {
							await act().catch(() => {});
						}
					}
					const waits = Object.values(kept.value.value).some(
						({ launch, queue, report, deletion }) =>
							(queue !== null && goesOn(queue)) ||
							report?.state === "running" ||
							[launch, report, deletion].some((one) => one?.state === "unclear" || one?.state === "sending"),
					);
					await sleep(waits ? LOOK_MS : 60_000, signal, (now) => {
						wake = now;
					});
				}
			});

			const isLost = (one: Launch | Report | Deletion) =>
				!sending.has(one.at) && (one.state === "unclear" || one.state === "sending");
			const isLate = ({ at }: { at: string }) => Date.now() - Date.parse(at) > LOST_MS;

			/** Whether `what` is still held for `one`: a person may have freed it, or it is held for a later one. */
			const isHeld = async (what: string, { at }: { at: string }) => (await holds.openOf(what, own()))?.at === at;

			async function settleLaunch(launch: Launch | null, signal: AbortSignal): Promise<void> {
				if (launch === null || sending.has(launch.at)) return;
				const key = startOf(launch.address);
				const held = await isHeld(key, launch);
				// One given up on is looked for as long as it is held.
				if (!isLost(launch) && !(launch.state === "notFound" && held)) return;
				// Starts the time where none runs.
				const late = !held || (await holds.isLate(key, own()));
				const job = await findStart(launch, signal);
				if (job !== "") {
					await began(launch, { job, run: launch.id, dir: "" });
					if (held) await holds.close(key, own(), launch.at);
				} else if (late && launch.state !== "notFound") await setLaunch({ ...launch, state: "notFound" });
				else return;
				follow();
			}

			async function settleQueue(queue: Launch | null, signal: AbortSignal): Promise<void> {
				if (queue === null || !goesOn(queue)) return;
				const job = await readJob(queue.address, queue.job, signal);
				const before = runOf(queue.items);
				const now = job === undefined ? { ...queue, queueState: "lost" as const } : queueNow(queue, job);
				if (JSON.stringify(now) === JSON.stringify(queue)) return;
				// Someone may have asked for its stop meanwhile, or begun another one.
				await update(queue.address, ({ queue: stored }) =>
					stored?.at === now.at ? { queue: { ...now, stop: stored.stop, stopWords: stored.stopWords } } : {},
				);
				const next = runOf(now.items);
				if (next !== "" && next !== before && now.runsDir !== "") {
					await watch(queue.address, { id: next, dir: folderOf(now.runsDir, next) }, before);
				}
				follow();
			}

			async function settleReport(report: Report | null, signal: AbortSignal): Promise<void> {
				if (report === null) return;
				const at = report.address;
				if (isLost(report)) {
					const since = Date.parse(report.at) - SECOND_MS;
					const found = (await readJobs(at, signal)).find((job) => {
						const { run_id, run_dir } = fieldsAt(job.data);
						const isIts = job.type === "stats" && run_id === report.run.id && run_dir === report.run.dir;
						return isIts && Date.parse(textOf(job.created_at) || textOf(job.started_at)) >= since;
					});
					if (found !== undefined)
						await setReport({ ...report, state: "running", job: textOf(found.job_id, 200) });
					else if (isLate(report)) await setReport({ ...report, state: "notFound" });
					return;
				}
				if (report.state !== "running") return;
				const job = await readJob(at, report.job, signal);
				const state = textOf(job?.state, 40);
				if (state === "running" || state === "pending") return;
				const words = textOf(job?.error, 600);
				const now = job === undefined ? "notFound" : state === "ok" ? "done" : "failed";
				await setReport({ ...report, state: now, words });
				follow();
			}

			async function settleDeletion(deletion: Deletion | null, signal: AbortSignal): Promise<void> {
				if (deletion === null || sending.has(deletion.at)) return;
				const { address: at, run } = deletion;
				const held = await isHeld(run.dir, deletion);
				if (!isLost(deletion) && !(held && ["notFound", "partial", "away"].includes(deletion.state))) return;
				const late = !held || (await holds.isLate(run.dir, own()));
				const left = await leftOf(deletion, { said: false, full: late }, signal);
				if (left.kind === "gone") {
					await setDeletion({ ...deletion, state: "deleted", words: "" });
					if (held) await holds.close(run.dir, own(), deletion.at);
					await forget(at, run);
				} else if (late && isLost(deletion)) {
					// Its folder stays held, as it may still be at it: only a person frees it.
					const state = left.kind === "whole" ? "notFound" : left.kind === "partial" ? "partial" : "away";
					await setDeletion({ ...deletion, state, words: "what" in left ? left.what : "" });
				} else return;
				follow();
			}

			return {
				launches: self.derive([kept.value, address.value], ([all, set]) => {
					const at = set || defaultAddress();
					return at === undefined ? NO_LAUNCHES : (all[backendOf(at)] ?? NO_LAUNCHES);
				}),
				plan: async (wanted, ctx) => (await look(wanted, ctx)).plan,
				// In turn only up to where it is held: from there on nobody else sends it, and others needn't wait for its answer.
				start: (wanted, ctx) => seeThrough(async () => (await inTurn("start", () => beginStart(wanted, ctx)))()),
				stopQueue: (args, ctx) => seeThrough(() => inTurn("stop", () => stopQueue(args, ctx))),
				report: (args, ctx) => seeThrough(() => inTurn("start", () => report(args, ctx))),
				lookDelete: ({ run: { id, dir } }, ctx) => lookDelete(reachable(), { id, dir }, within(ctx)),
				// In turn with the starts: a run that goes must not be resumed meanwhile.
				remove: (args, ctx) => seeThrough(async () => (await inTurn("start", () => beginRemoval(args, ctx)))()),
				lookGrant: ({ path }, ctx) => lookGrant(path, within(ctx)),
				grant: (args, ctx) => seeThrough(() => grant(args, ctx)),
			};
		},
		{ linger: LINGER_MS },
	);
}

const deletedAs = (kind: Deleted["kind"], more: Partial<Deleted> = {}): Deleted => ({
	...{ kind, words: "", issues: [], token: "" },
	...more,
});

type RemoveWanted = { run: RunRef; typed: string; token: string; incomplete: string; caller: string };

const hash = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 22);
const folderOf = (runsDir: string, id: string) => `${runsDir.replace(/\/+$/, "")}/${id}`;
const codeOf = (error: unknown): string => (error instanceof BackendFailure ? (error.answer?.code ?? "") : "");
const wordsOf = ({ answer, message }: BackendFailure): string => answer?.words || answer?.code || message;

/** Whether there is more to come of a queue: its job ends before its runs do. */
const goesOn = ({ queueState, items }: Launch): boolean =>
	queueState === "running" || (queueState !== "lost" && items.some(({ state }) => state === "running"));

/** The run a queue is at: the one computed, else the last one that began. */
const runOf = (items: readonly QueueItem[]): string =>
	items.find(({ state }) => state === "running")?.run ?? items.findLast(({ state }) => state !== "pending")?.run ?? "";

/** `launch` as its queue's job has it. */
function queueNow(launch: Launch, job: Fields): Launch {
	if (!launch.queue) return launch;
	const state = textOf(job.state, 40).toLowerCase();
	const items = listOf(fieldsAt(job.data).queue).map((item, at): QueueItem => {
		const { filter, run_id, state, error } = fieldsAt(item);
		return {
			// As the person named it: the backend has it without the characters it doesn't take.
			filter: launch.items[at]?.filter ?? textOf(filter, 80),
			run: textOf(run_id, 1024),
			state: textOf(state, 40).toLowerCase(),
			error: textOf(error, 600),
		};
	});
	const isOver = ["ok", "error", "cancelled"].includes(state);
	return {
		...launch,
		items: items.length === 0 ? launch.items : items,
		queueState: isOver ? (state as "ok" | "error" | "cancelled") : "running",
		words: textOf(job.error, 600),
	};
}

/**
 * How the backend answered a deletion. `isAnswered`: it did, so nothing goes on there. An answer without a code of the
 * backend's may be a proxy's that gave up waiting.
 */
type Went = Deleted & { readonly isAnswered?: boolean };

/** Sends a deletion. Any answer but a known no may come of one that broke off half-way. */
async function sendDeletion(at: string, run: RunRef, incomplete: boolean): Promise<Went> {
	let said: BackendFailure["answer"];
	const sent = await sendOnce(async () => {
		try {
			await deleteRun(at, run, incomplete, AbortSignal.timeout(600_000), claimOf(run.dir));
		} catch (error) {
			if (error instanceof BackendFailure) said = error.answer;
			throw error;
		}
	}, NOTHING_DELETED);
	const mounts = listOf(said?.details?.mount_points).map((one) => textOf(one, 1024));
	const folders = sent.kind === "refused" && sent.busy === "twoFolders" ? sent.words : "";
	const target = said?.code === "RUN_DIR_IS_LINK" ? textOf(said.details?.target, 4096) : "";
	const words = mounts.filter(Boolean).join(", ") || folders || target || said?.words || said?.code || "";
	const more = { words, issues: [], token: "", isAnswered: sent.kind === "done" || (said?.code ?? "") !== "" };
	if (sent.kind === "done") return { ...more, kind: "deleted" };
	if (sent.kind === "unclear") return { ...more, kind: "unclear" };
	const issues = listOf(said?.details?.capture_issues).map((issue) => {
		const { path, reason } = fieldsAt(issue);
		return { path: textOf(path, 1024), reason: textOf(reason, 200) };
	});
	const unseen = sent.kind === "refused" ? unseenOf(sent.busy ?? "") : undefined;
	const kind = unseen ?? WHY_NOT[said?.code ?? ""] ?? "refused";
	// One code for both: a mount that was there before, and one that came while the files went (tile_compile 8e7974c7).
	const isLate = kind === "mounted" && /^Deleting was broken off\b/.test(said?.words ?? "");
	return { ...more, kind: isLate ? "mountedLate" : kind, issues };
}

/** What the backend says of a queue before it writes anything, as the plan says it; whatever status it comes with. */
function againstOf(error: unknown): StartObstacle | undefined {
	const answer = error instanceof BackendFailure ? error.answer : undefined;
	const { filters, filter, pattern, input_dir, input_dirs, run_id, run_dir } = answer?.details ?? {};
	const text = (value: unknown) => textOf(value, 4096);
	switch (answer?.code) {
		case "FLAT_PER_FILTER_REQUIRED":
			return { code: "flatMissing", what: listOf(filters).map(text).filter(Boolean).join(", ") };
		case "FLAT_SPEC_INVALID":
			return { code: "flatRefused", what: text(filter) };
		case "QUEUE_PATTERN_NO_MATCH":
			return { code: "noFiles", what: `${text(input_dir)}: ${text(pattern)}` };
		case "QUEUE_DUPLICATE_ID":
			return { code: "sameId", what: text(run_id) };
		case "QUEUE_ALL_DISABLED":
			return { code: "noInput", what: "" };
		case "QUEUE_TARGET_EXISTS":
			return { code: "targetExists", what: text(run_dir) };
		case "RUN_TARGET_EXISTS":
			return { code: "runExists", what: text(run_dir) };
		case "MULTIPLE_INPUT_DIRS":
			return { code: "severalInputs", what: listOf(input_dirs).map(text).filter(Boolean).join(", ") };
		default:
			return undefined;
	}
}

const WHY_NOT: Readonly<Partial<Record<string, Deleted["kind"]>>> = {
	RUN_ACTIVE: "active",
	MOUNT_INSIDE_RUN: "mounted",
	RUN_DIR_IS_LINK: "linked",
	RAW_SOURCE_INSIDE_RUN: "rawInside",
	LEARNING_SNAPSHOT_INCOMPLETE: "incomplete",
	LEARNING_SNAPSHOT_FAILED: "snapshot",
	RUN_IDENTITY_CONFLICT: "identity",
	RUN_ID_ALIAS_CONFLICT: "otherFolder",
	RUN_ID_AMBIGUOUS: "twoFolders",
};
