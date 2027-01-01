// The tools on the server, for everyone at a table: planned, sent once after a person confirmed them, written down before
// that, and followed until they end. A restart of the Pi finds what became of one from what was written down.

import { defaultAddress } from "../backend/address.ts";
import { BackendFailure, isAway, problemOf } from "../backend/failure.ts";
import { readReport } from "../backend/http.ts";
import { type Fields, fieldsAt, listOf, textOf } from "../backend/parse.ts";
import type { Param } from "../config/catalog.ts";
import { readValue } from "../config/values.ts";
import { messages } from "../messages.ts";
import { AddressValue, LightsValue, ProgramsValue, TableDesk, TableFeed } from "../own.server.ts";
import { programRefused } from "../program-refusal.ts";
import { isProgramKey, programChanges, programsAmong, programsOf } from "../programs.ts";
import type { Released, Unclear } from "../run-control.ts";
import { backendOf, busyOf, sendOnce } from "../send-once.ts";
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	uuidv7,
} from "../shell/objects.ts";
import { claimOf, Holds, inTurn, keeperOf } from "../shell/orders.ts";
import { checkCaller } from "../shell/rights.ts";
import { createHash } from "../shell/runtime.ts";
import { ServerRuntime } from "../shell/serve.ts";
import { sleep } from "../sleep.ts";
import { heldStems, holdOfFiles } from "../writers.ts";
import {
	type BackendJob,
	cancelJob,
	checkOnline,
	detectAstap,
	type Followed,
	REPORT_FILE,
	readInputs,
	readJob,
	readJobs,
	readPhases,
	readSiril,
	readStackBase,
	readStacked,
	sendOrder,
} from "./calls.ts";
import { type Originals, obstacle } from "./draft.ts";
import { DOWNLOADS, TYPES, WRITES_FILES } from "./facts.ts";
import {
	type Agreed,
	type Astap,
	jobsOf,
	type Online,
	type Order,
	type OrderKind,
	type Progress,
	type Siril,
	type ToolCancelled,
	type ToolJob,
	type ToolStarted,
} from "./model.ts";
import { CANCELS, isGoing, resultOf } from "./orders.ts";
import { TableTools, ToolsValue } from "./own.ts";
import { nameOf, runFolder } from "./paths.ts";
import { type Looked, noteCancel, planOrder } from "./plan.ts";
import { INPUT_PATHS, type StackList, stackInputs, stackParams } from "./stack-params.ts";
import { pccParams } from "./values.ts";

const LINGER_MS = 10_000;
/** Between two looks at what goes on. */
const LOOK_MS = 1500;
/** Between two looks for what was sent without an answer: all the backend's jobs are read for it. */
const FIND_MS = 5000;

/** The plans something was sent with, by what is their own: each is good for one. */
const used = new Set<string>();

export function serveTools(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TableTools,
		({ table }, self) => {
			const address = AddressValue.at(self, table);
			const kept = ToolsValue.at(self, table);
			const feed = self.get(TableFeed, { table });
			const desk = self.get(TableDesk, { table });
			const lights = LightsValue.at(self, table);
			const confirmed = ProgramsValue.at(self, table);
			const runtime = self.registry(ServerRuntime);
			/**
			 * Sees `act` through although everyone leaves the table: a reference of the server's own keeps this object, which
			 * else would end some seconds after them and could note nothing any more.
			 */
			const seeThrough = <T>(act: () => Promise<T>): Promise<T> =>
				runtime.value.host.root(async (root) => {
					await root.get(TableTools, { table });
					return act();
				}, BACKGROUND_CONTEXT);
			const store = self.get(Holds, {});
			const holds = keeperOf(store);
			const progress = self.writable<Record<string, Progress>>({});
			const astap = self.writable<Astap | null>(null);
			const siril = self.writable<Siril | null>(null);
			const online = self.writable<Online | null>(null);
			// The object's own context: what was sent is seen through also when the page closes.
			let live: Ctx<PiRoamPrincipal> | undefined;
			let wake: () => void = () => {};
			/** What this very process is sending: nobody else has to look for it. */
			const sending = new Set<string>();

			const addressNow = () => address.value.value || defaultAddress();
			self.on(address.value, () => {
				for (const known of [astap, siril, online]) known.set(null);
				progress.set({});
			});
			const notReady = () =>
				invalid("args", "tile-compile: there is no backend to ask", { message: messages.message("noBackend") });
			const reachable = (): string => {
				const at = addressNow();
				if (at === undefined) throw notReady();
				return at;
			};
			const own = (): Ctx<PiRoamPrincipal> => {
				if (live === undefined) throw notReady();
				return live;
			};
			const within = (ctx: Ctx<PiRoamPrincipal>) => ctx.abortSignal ?? AbortSignal.timeout(180_000);

			/** Has the backend look for ASTAP, and shows what it found. */
			async function detect(at: string, signal: AbortSignal): Promise<Astap> {
				const { program, dataDir } = kept.value.value.form;
				const found = await detectAstap(at, { program, dataDir }, signal);
				if (addressNow() === at) {
					foundFor = `${program}\n${dataDir}`;
					astap.set(found);
				}
				return found;
			}
			/** With what set ASTAP was looked for last. */
			let foundFor = "";
			async function astapFolder(at: string, signal: AbortSignal): Promise<string> {
				const { program, dataDir } = kept.value.value.form;
				if (dataDir !== "") return dataDir;
				const known = foundFor === `${program}\n${dataDir}` ? astap.value : null;
				return (known ?? (await detect(at, signal))).dataDir;
			}
			/** The lights and all that calibrates them: of this table's lights, draft, config, shown run and raw stack. */
			async function originals(at: string, signal: AbortSignal): Promise<Originals> {
				/** What the backend answers with a no isn't there; without an answer nobody knows. */
				const unsaid = (error: unknown): never[] => {
					if (error instanceof BackendFailure && error.answer !== undefined) return [];
					throw error;
				};
				const base = await readStackBase(at, signal).catch(unsaid);
				const { input, filters } = lights.value.value;
				const { stack } = kept.value.value.form;
				const { values, run } = desk.config.value;
				const drafted = Object.entries(desk.draft.value.edits).map(([path, { json }]) => [path, json] as const);
				const named = [...Object.entries(values), ...Object.entries(run?.values ?? {}), ...drafted]
					.filter(([path]) => /^calibration\.\w+_(dir|master)$/.test(path))
					.map(([, json]) => json);
				const own = [...named, ...INPUT_PATHS.flatMap((path) => stack[path] ?? [])].map((json) => {
					const value: unknown = JSON.parse(json);
					return typeof value === "string" ? value : "";
				});
				const shown = feed.monitor.value?.run;
				const ofRun = shown === undefined ? [] : await readInputs(at, shown, signal).catch(unsaid);
				const given = stackInputs(fieldsAt(base, "config"));
				const paths = [input, ...ofRun, ...filters.map(({ folder }) => folder), ...own, ...given].filter(Boolean);
				const unknown = shown !== undefined && ofRun.length === 0 ? nameOf(runFolder(shown.dir)) : "";
				return { paths: [...new Set(paths)], unknown };
			}
			/** The folder for Siril's catalog is the one the calibration would look in. */
			async function lookSiril(at: string, signal: AbortSignal, ctx: Ctx): Promise<Siril> {
				const { "pcc.siril_catalog_dir": folder } = await pccValues(ctx);
				const found = await readSiril(at, folder === undefined ? "" : String(JSON.parse(folder)), signal);
				if (addressNow() === at) siril.set(found);
				return found;
			}
			async function pccList(ctx: Ctx): Promise<Param[]> {
				const { params } = await desk.catalog(ctx);
				return pccParams(new Map(params.map((param) => [param.path, param])));
			}
			async function pccValues(ctx: Ctx): Promise<Record<string, string>> {
				const [set, saved] = [kept.value.value.form.pcc, desk.config.value.values];
				const list = await pccList(ctx);
				return Object.fromEntries(list.map(({ path, fallback }) => [path, set[path] ?? saved[path] ?? fallback]));
			}
			async function stackList(answer: Fields, ctx: Ctx): Promise<StackList> {
				const { params } = await desk.catalog(ctx);
				return stackParams(answer, new Map(params.map((param) => [param.path, param])));
			}
			/** Refused in words when nobody can say what the raw stack takes. */
			const stackBase = (ctx: Ctx<PiRoamPrincipal>) =>
				readStackBase(reachable(), within(ctx)).catch(() => {
					throw notReady();
				});
			/** The run a raw stack makes: its folder's name is its id. */
			const runOf = ({ target }: ToolJob) => ({ id: nameOf(target), dir: target });
			/** The last raw stack with a report, and the report's key: another one for each. */
			function reportNow() {
				const [job] = jobsOf(kept.value.value.jobs, "stack");
				return job?.stacked?.hasReport === true ? { job, key: `${Date.parse(job.at)}` } : undefined;
			}
			/** What an order is held by at its backend: what its files begin with, whoever writes them, else its kind. */
			const keyOf = (at: string, kind: OrderKind, stem: string) =>
				WRITES_FILES.has(kind) ? holdOfFiles(at, stem) : ["tool", backendOf(at), kind].join(" ");
			/** A raw stack is one at a time, and holds its folder too: whoever asks for that one has to learn of it. */
			async function hold(job: ToolJob): Promise<void> {
				const mark = { address: job.address, at: job.at };
				if (job.kind === "stack") await holds.mark(holdOfFiles(job.address, job.stem), own(), mark);
				await holds.mark(keyOf(job.address, job.kind, job.stem), own(), mark);
			}
			/** Lets go of all that was held by `key`, or of what the order sent at that moment holds besides. */
			async function letGo(key: string, ctx: Ctx): Promise<void> {
				const all = await store.all(ctx);
				const { at, address } = all[key] ?? {};
				const same = Object.keys(all).filter(
					(one) => one.startsWith("tool ") && all[one]?.at === at && all[one]?.address === address,
				);
				for (const one of new Set([...same, key])) await holds.close(one, ctx);
			}
			async function look(order: Order, at: string, signal: AbortSignal, ctx: Ctx): Promise<Looked> {
				const { form, jobs } = kept.value.value;
				const ground = {
					// What came of a job of another backend is on that one's disk.
					...{
						address: at,
						form,
						jobs: jobs.filter(({ address }) => backendOf(address) === backendOf(at)),
						signal,
						detect: () => detect(at, signal),
					},
					astapFolder: () => astapFolder(at, signal),
					originals: () => originals(at, signal),
					siril: () => lookSiril(at, signal, ctx),
					pccValues: () => pccValues(ctx),
					// Naming none is no other program: the runner then looks where it always does.
					programs: (text: string) =>
						programChanges(programsOf(text), programsAmong(desk.config.value.values), confirmed.value.value, [
							programsOf(""),
						]).filter(({ value }) => value !== ""),
					stackList: (answer: Fields) => stackList(answer, ctx),
					lightsRuns: lights.value.value.runsDir,
					isHeld: (dir: string) => holds.isOpen(dir, ctx),
					heldStems: () => heldStems({ address: at, holds: store }, ctx),
				};
				const looked = await planOrder(ground, order, feed.runs.value);
				const { plan } = looked;
				const key = keyOf(at, order.kind, plan.stem);
				if (!(await holds.isOpen(key, ctx))) return looked;
				const why = holds.isFlying(key)
					? obstacle("sending")
					: obstacle("unclear", (await holds.isLate(key, ctx)) ? "late" : "");
				const obstacles = [...plan.obstacles, why];
				return { ...looked, plan: { ...plan, kind: "blocked", token: "", obstacles } };
			}

			/** Writes `job` down in the place of the last one of its kind. What is still looked for stays beside it. */
			const put = (job: ToolJob) =>
				kept.update((now) => {
					const others = now.jobs.filter((one) => one.kind !== job.kind || isGoing(one));
					return { ...now, jobs: [...others, job] };
				}, own());
			/** Writes down what became of `job`, unless another one took its place. */
			const change = (job: ToolJob, more: Partial<ToolJob>) =>
				kept.update(
					(now) => ({ ...now, jobs: now.jobs.map((one) => (one.at === job.at ? { ...one, ...more } : one)) }),
					own(),
				);
			const ended = () => ({ endedAt: new Date().toISOString() });

			/** Notes an order and what it holds, all but sends it: answers why it isn't to be, or what sends it. */
			async function begin(
				{ order, token, agreed, caller }: { order: Order; token: string; agreed: Agreed; caller: string },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<() => Promise<ToolStarted>> {
				const answer = (kind: ToolStarted["kind"]) => async (): Promise<ToolStarted> => ({ kind, words: "" });
				const at = reachable();
				const { plan, drafted, before } = await look(order, at, within(ctx), ctx);
				if (plan.kind !== "ready") return answer("blocked");
				const [stands = "", nonce = ""] = token.split(" ");
				if (plan.token !== stands || nonce === "" || used.has(nonce)) return answer("moved");
				if (
					(plan.files.some(({ exists }) => exists) && !agreed.replace) ||
					(plan.inRuns.length > 0 && !agreed.intoRun) ||
					(plan.computes && plan.others.length > 0 && !agreed.besideRun)
				) {
					return answer("unagreed");
				}
				// Asked for again: the look took its time, and the right may be gone.
				await checkCaller(caller);
				// Another backend was set meanwhile: the table is that one's by now.
				if (addressNow() !== at) return answer("moved");
				const { mark, target, path, body, undone, lacks } = drafted;
				const { stem } = plan;
				const job: ToolJob = {
					...{
						kind: order.kind,
						address: at,
						state: "sending",
						job: "",
						at: new Date().toISOString(),
						endedAt: "",
					},
					...{ target, stem, files: plan.files.map((file) => file.path), words: "" },
					...{ solved: null, calibrated: null, scanned: null, stacked: null },
					mark: { ...mark, also: [...(mark.also ?? [])], before: mark.type === "" ? [] : [...before] },
				};
				const key = keyOf(at, order.kind, stem);
				used.add(nonce);
				// Written down first: should the Pi stop now, the next one looks for it instead of anyone sending it again.
				sending.add(job.at);
				try {
					await hold(job);
					await put(job);
					// Whoever left before it was sent didn't want it, and what was looked at was this backend's.
					if (ctx.abortSignal?.aborted === true || addressNow() !== at) {
						await letGo(key, own());
						sending.delete(job.at);
						await change(job, { state: "refused", ...ended() });
						return answer("moved");
					}
				} catch (error) {
					await letGo(key, own());
					sending.delete(job.at);
					throw error;
				}
				return () => send(job, { path, body, undone, lacks });
			}

			/** Sends `job` once, and notes what came of it. */
			async function send(
				job: ToolJob,
				{ path, body, undone, lacks }: Pick<Looked["drafted"], "path" | "body" | "undone" | "lacks">,
			): Promise<ToolStarted> {
				const { address: at, mark } = job;
				const key = keyOf(at, job.kind, job.stem);
				// Not the caller's signal: once sent it is seen through.
				let status = 0;
				/** The run whose folder is worked in: the backend looks for that before it does anything. */
				let active: string | undefined;
				const sent = await sendOnce(() =>
					sendOrder(at, path, { ...body, ...claimOf(key) }, AbortSignal.timeout(300_000)).catch(
						(error: unknown) => {
							if (error instanceof BackendFailure) status = error.answer?.status ?? 0;
							if (busyOf(error) !== undefined && error instanceof BackendFailure) {
								active = textOf(error.answer?.details?.run_id, 1024);
							}
							throw error;
						},
					),
				);
				const id = sent.kind === "done" ? textOf(sent.value.job_id, 200) : "";
				let kind: "done" | "refused" | "halfway" | "unclear" = sent.kind;
				// It said yes to something that has a job, and didn't name it.
				if (kind === "done" && mark.type !== "" && id === "") kind = "unclear";
				// An answer, and none that says that nothing was done: over all the same, but for a job, which is looked for.
				if (status !== 0 && !undone.includes(status) && active === undefined)
					kind = mark.type === "" ? "halfway" : "unclear";
				let words = sent.kind === "refused" ? sent.words : "";
				const missing = sent.kind === "done" && mark.type === "" ? lacks(sent.value) : [];
				if (missing.length > 0) {
					kind = "halfway";
					words = missing.join(", ");
				}
				if (kind === "unclear") await holds.lost(key, own());
				else await letGo(key, own());
				const state = kind !== "done" ? kind : mark.type === "" ? "done" : "running";
				await change(job, {
					state,
					job: id,
					words,
					...(state === "running" || state === "unclear" ? {} : ended()),
				});
				sending.delete(job.at);
				wake();
				if (active !== undefined) return { kind: "runActive", words: active };
				return { kind: state === "running" ? "started" : kind, words };
			}

			async function cancel(
				{ kind, job: id, caller }: { kind: OrderKind; job: string; caller: string },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<ToolCancelled> {
				const answer = (kind: ToolCancelled["kind"], words = ""): ToolCancelled => ({ kind, words });
				const job = kept.value.value.jobs.find((one) => one.kind === kind && one.job === id);
				const call = CANCELS[kind]?.(id);
				if (job?.state !== "running" || call === undefined) return answer("none");
				// Where it was sent, whatever the table asks by now: another backend may have a job of the same id.
				const at = job.address;
				const now = await readJob(at, id, job.mark.type, within(ctx));
				if (now.state !== "running") return answer("none");
				// Unpacking can't be ended, and half of it would look like a catalog.
				if (DOWNLOADS.has(kind) && !["", "download"].includes(now.progress.stage)) return answer("none");
				await checkCaller(caller);
				const sent = await sendOnce(() => cancelJob(at, call.path, call.body, AbortSignal.timeout(30_000)));
				if (DOWNLOADS.has(kind) && sent.kind !== "refused") noteCancel(at, job.mark.type);
				wake();
				return answer(sent.kind === "done" ? "requested" : sent.kind, sent.kind === "refused" ? sent.words : "");
			}

			self.onLive(async (ctx) => {
				const signal = ctx.abortSignal ?? new AbortController().signal;
				live = ctx;
				while (!signal.aborted) {
					const goesOn = kept.value.value.jobs.filter(isGoing);
					// The backend away, it is asked again: what goes on there goes on without us.
					for (const job of goesOn) await follow(job.address, job, signal).catch(() => {});
					if (signal.aborted) return;
					const isFollowed = goesOn.some(({ state }) => state === "running");
					await sleep(isFollowed ? LOOK_MS : goesOn.length > 0 ? FIND_MS : 60_000, signal, (now) => {
						wake = now;
					});
				}
			});

			const show = (kind: OrderKind, now: Progress | undefined) => {
				const { [kind]: _before, ...others } = progress.value;
				progress.set(now === undefined ? others : { ...others, [kind]: now });
			};

			async function follow(at: string, job: ToolJob, signal: AbortSignal): Promise<void> {
				if (job.state !== "running") return find(at, job, signal);
				const now: Followed = await readJob(at, job.job, job.mark.type, signal);
				if (signal.aborted) return;
				// Without its log it goes on all the same.
				const phases = job.kind === "stack" ? await readPhases(at, job.job, signal).catch(() => []) : [];
				if (now.state === "running") {
					const part =
						phases.length === 0
							? now.progress.part
							: phases.reduce((sum, { status, part }) => sum + (isPast(status) ? 1 : part), 0) / phases.length;
					show(job.kind, { ...now.progress, part, phases });
					return;
				}
				const stacked =
					job.kind === "stack" && now.state !== "lost"
						? await readStacked(at, runOf(job), phases, signal).catch((error) => {
								// Away: the whole job is looked at again.
								if (isAway(error)) throw error;
								return null;
							})
						: null;
				const words = "words" in now ? now.words : "";
				await change(job, {
					state: now.state === "done" && job.kind === "stack" && stacked === null ? "unreadable" : now.state,
					words,
					stacked,
					...ended(),
					...("data" in now ? resultOf(job, now.data, now.state === "done") : {}),
				});
				show(job.kind, undefined);
				if (addressNow() !== at) return;
				// What is installed is another by now. Looking for it would run it: that is for a person to want.
				if (job.kind === "install") astap.set(null);
				if (job.kind === "catalog" && now.state === "done" && astap.value !== null) {
					const id = job.mark.value as Order["catalog"];
					const { catalogs, leftovers, ...others } = astap.value;
					astap.set({
						...others,
						catalogs: [...catalogs.filter((one) => one !== id), id],
						leftovers: leftovers.filter((one) => one !== id),
					});
				}
				if (job.kind === "siril") await lookSiril(at, signal, own()).catch(() => {});
			}

			/** Looks for one that was sent without an answer: a job like it that wasn't there before. */
			async function find(at: string, job: ToolJob, signal: AbortSignal): Promise<void> {
				if (sending.has(job.at)) return;
				const key = keyOf(at, job.kind, job.stem);
				const open = await holds.openOf(key, own());
				// Someone else freed it, or it is held for a later one by now.
				if (open?.at !== job.at) {
					await change(job, { state: "freed", ...ended() });
					return;
				}
				// Starts the time where none runs, as after a restart of the Pi.
				await holds.isLate(key, own());
				if (job.state === "sending") await change(job, { state: "unclear" });
				// Of a saved picture nothing tells but its files, and they may be half written: a person looks.
				if (job.mark.type === "") return;
				const found = (await readJobs(at, signal)).find((one) => isLike(one, job));
				// None yet proves nothing: it stays unclear until it is found or a person frees it.
				if (found === undefined) return;
				await change(job, { state: "running", job: found.id });
				await letGo(key, own());
				wake();
			}

			/** What is known of an order held, for the person who is to free it. */
			async function lookUnclear(
				now: string,
				key: string,
				kind: OrderKind,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Unclear> {
				const nothing = { token: "", at: "", run: "", gone: "", jobs: [], events: [], log: null };
				const held = await holds.openOf(key, ctx);
				if (held === undefined) return { ...nothing, kind: "none" };
				if (!(await holds.isLate(key, ctx))) return { ...nothing, kind: "waiting" };
				try {
					const types = WRITES_FILES.has(kind) ? [TYPES.solve, TYPES.pcc] : [TYPES[kind]];
					let gone = "";
					const all = await readJobs(held.address, within(ctx)).catch((error) => {
						// A backend that moved is never back: what the table asks now is all there is to go by.
						if (!isAway(error) || backendOf(held.address) === backendOf(now)) throw error;
						gone = held.address;
						return readJobs(now, within(ctx));
					});
					const active = all.filter(({ isActive }) => isActive);
					const jobs = active.map(({ id, type, data }) => ({ id, type, run: textOf(data.run_id, 1024) }));
					const events = all
						.filter((one) => types.includes(one.type))
						.slice(0, 5)
						.map(({ id, state, createdAt }) => ({ at: createdAt, kind: state, job: id }));
					const shown = { at: held.at, gone, jobs, events, log: null };
					const token = createHash("sha256")
						.update(JSON.stringify([key, held.address, shown]))
						.digest("base64url");
					// One of its type that goes on may be the very one sent.
					return {
						...shown,
						run: "",
						token,
						kind: active.some((one) => types.includes(one.type)) ? "active" : "ready",
					};
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					return { ...nothing, kind: "failed" };
				}
			}

			async function release(
				{
					kind,
					stem,
					address,
					token,
					gone,
					caller,
				}: { kind: OrderKind; stem: string; address: string; token: string; gone: boolean; caller: string },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Released> {
				// Read once: what is let go is what was looked at.
				const now = reachable();
				const key = keyOf(address || now, kind, stem);
				const known = await lookUnclear(now, key, kind, ctx);
				if (known.kind !== "ready") return { kind: known.kind };
				if (known.token !== token || (known.gone !== "" && !gone)) return { kind: "moved" };
				await checkCaller(caller);
				await letGo(key, ctx);
				wake();
				return { kind: "released" };
			}

			return {
				tools: self.derive(
					[kept.value, progress, astap, siril, online],
					([{ form, jobs }, progress, astap, siril, online]) => ({ form, jobs, progress, astap, siril, online }),
				),
				stackParams: async (ctx) => {
					try {
						const list = await stackList(await readStackBase(reachable(), within(ctx)), ctx);
						return {
							groups: list.groups.map(({ id, paths }) => ({ id, paths: [...paths] })),
							params: [...list.params],
							ignored: [...list.ignored],
						};
					} catch (error) {
						if (!(error instanceof BackendFailure)) throw error;
						return { groups: [], params: [], ignored: [] };
					}
				},
				reportKey: async () => reportNow()?.key ?? "",
				report: async ({ key }, ctx) => {
					const now = reportNow();
					if (now?.key !== key) return null;
					return readReport(now.job.address, runOf(now.job), REPORT_FILE, within(ctx));
				},
				setValues: async ({ of, changes, owner }, ctx) => {
					const all = of === "pcc" ? await pccList(ctx) : (await stackList(await stackBase(ctx), ctx)).params;
					const params = new Map(all.map((param) => [param.path, param]));
					const set = changes.map(({ path, typed }): [string, string | null] => {
						const param = params.get(path);
						const read = param && (typed === null ? null : readValue(param, typed));
						if (read === null) return [path, null];
						if (read?.ok) return [path, read.value.json];
						const why = read?.why ?? { kind: "unknown" };
						throw invalid("args", `tile-compile: ${path} can't be set so`, {
							message: messages.message("valueRefused", path, why.kind, "allowed" in why ? why.allowed : ""),
						});
					});
					// As in the draft: an owner alone names a program, and typed by one it is let through at once.
					const named = set.flatMap(([path, json]) =>
						isProgramKey(path) && json !== null && json !== params.get(path)?.fallback ? [{ path, json }] : [],
					);
					if (!owner && named.length > 0) throw programRefused();
					for (const { path, json } of named) {
						await desk.confirmProgram({ path, value: String(JSON.parse(json)) }, ctx);
					}
					await kept.update((now) => {
						const values = { ...now.form[of], ...Object.fromEntries(set) };
						const kept = Object.fromEntries(
							Object.entries(values).filter((one): one is [string, string] => one[1] !== null),
						);
						return { ...now, form: { ...now.form, [of]: kept } };
					}, ctx);
					return null;
				},
				look: async ({ what }, ctx) => {
					try {
						const [at, signal] = [reachable(), within(ctx)];
						if (what === "astap") await detect(at, signal);
						else if (what === "siril") await lookSiril(at, signal, ctx);
						else online.set(await checkOnline(at, signal));
						return { problem: "" };
					} catch (error) {
						return { problem: problemOf(error) };
					}
				},
				plan: async ({ order }, ctx) => {
					const { plan } = await look(order, reachable(), within(ctx), ctx);
					return plan.token === "" ? plan : { ...plan, token: `${plan.token} ${uuidv7()}` };
				},
				// Only up to where it is held in turn: from there on nobody else sends it, and others needn't wait for its answer.
				start: (args, ctx) => seeThrough(async () => (await inTurn("start", () => begin(args, ctx)))()),
				lookUnclear: async ({ kind, stem, address }, ctx) => {
					const now = reachable();
					return lookUnclear(now, keyOf(address || now, kind, stem), kind, ctx);
				},
				// In turn with the starts: nothing may be sent while it is freed.
				free: (args, ctx) => inTurn("start", () => release(args, ctx)),
				cancel: (args, ctx) => inTurn("stop", () => cancel(args, ctx)),
			};
		},
		{ linger: LINGER_MS },
	);
}

const isPast = (status: string) => status === "ok" || status === "skipped";

/** Whether a job may be the one that was sent: with all it was given, as another's may write to the same place. */
const isLike = ({ id, type, data }: BackendJob, { mark }: ToolJob) =>
	type === mark.type &&
	data[mark.key] === mark.value &&
	!mark.before.includes(id) &&
	mark.also.every(({ key, value }) => data[key] === value || listOf(data[key]).includes(value));
