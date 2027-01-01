// The desk as an object of the server: the config and its draft, the scan of the lights, and the ways to the backend for
// them. Who may ask for what is `server.ts`'s to say.

import { defaultAddress } from "./backend/address.ts";
import { type Preset, readCurrent, readHelp, readVersion, readVersions } from "./backend/config.ts";
import { BackendFailure, isAway } from "./backend/failure.ts";
import { readConfig, readRuns } from "./backend/http.ts";
import { readFolder, readScan, type ScanJob, startScan } from "./backend/scan.ts";
import {
	basisOf,
	cleared,
	DraftRefusal,
	edited,
	foreignChanges,
	type Ground,
	rebased,
	refused,
	type StoredDraft,
	savedValue,
	sending,
	settled,
	withSituation,
	withValues,
	withWhole,
} from "./config/draft.ts";
import { scanned } from "./config/lights.ts";
import { readValue } from "./config/values.ts";
import { configValues } from "./config/yaml.ts";
import { ConfigWatch, type Known, NOTHING_KNOWN } from "./config-watch.ts";
import { type Config, type HelpText, type Monitor, type RunRef, sameRun } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	AddressValue,
	DraftValue,
	type KeptDraft,
	LightsValue,
	ProgramsValue,
	ScanValue,
	TableDesk,
	TableFeed,
} from "./own.server.ts";
import { programRefused } from "./program-refusal.ts";
import { isProgramKey, PROGRAM_KEYS } from "./programs.ts";
import { whileThere } from "./released.ts";
import { reviewDraft, saveDraft } from "./save.ts";
import { seerOf } from "./see-through.ts";
import { type Context, type Ctx, type FacetHost, invalid, type PiRoamPrincipal } from "./shell/objects.ts";
import { ServerRuntime } from "./shell/serve.ts";
import { sleep } from "./sleep.ts";
import { saveTemplate } from "./template.ts";

const LINGER_MS = 10_000;
const SCAN_MS = 1500;
/** Failed reads of a scan in a row before the backend is asked for something else. */
const SCAN_TRIES = 4;
const HELP_MS = 10 * 60_000;

type RunConfig = Config["run"];

export function serveDesk(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TableDesk,
		({ table }, self) => {
			const address = AddressValue.at(self, table);
			const draft = DraftValue.at(self, table);
			const confirmed = ProgramsValue.at(self, table);
			const lights = LightsValue.at(self, table);
			const scan = ScanValue.at(self, table);
			const feed = self.get(TableFeed, { table });
			const known = self.writable<Known>(NOTHING_KNOWN);
			const runConfig = self.writable<RunConfig>(null);
			const seeThrough = seerOf(self.registry(ServerRuntime), (root) => root.get(TableDesk, { table }));
			const addressNow = () => address.value.value || defaultAddress();
			const watch = self.open(
				async () => {
					const opened: ConfigWatch = new ConfigWatch(
						whileThere(
							(now) => known.set(now),
							() => opened.stop(),
						),
					);
					opened.setAddress(addressNow());
					return opened;
				},
				(opened) => opened.stop(),
			);
			self.on(address.value, () => watch.value.setAddress(addressNow()));

			// The object's own context: what it writes on its own isn't given up with the page that asked.
			let live: Ctx<PiRoamPrincipal> | undefined;
			/** The draft, a save of its own taken in as soon as the file shows it. */
			const draftNow = (): StoredDraft => taken(known.value, draft.value.value);
			/** Stores what `draftNow` answers: later saves by others are told from this one. */
			function takeInSave() {
				const { ground } = known.value;
				if (live === undefined || ground === undefined || draftNow() === draft.value.value) return;
				// Refused as the object ends: the next one does it.
				draft.update((now) => stored(settled(now, ground.current)), live).catch(() => {});
			}
			self.on(known, () => takeInSave());

			let wakeScan: () => void = () => {};
			self.on(scan.value, () => wakeScan());
			self.onLive(async (ctx) => {
				const signal = ctx.abortSignal ?? new AbortController().signal;
				live = ctx;
				takeInSave();
				await Promise.all([followScan(ctx, signal), followRunConfig(signal)]);
			});

			/** Asks after the table's scan while it goes on; the job is kept, so a restart of the Pi loses nothing. */
			async function followScan(ctx: Ctx<PiRoamPrincipal>, signal: AbortSignal) {
				let failures = 0;
				while (!signal.aborted) {
					const { job, scan: now } = scan.value.value;
					const at = addressNow();
					if (now.state === "running" && job !== "" && at !== undefined) {
						// Away, it is asked again: the scan goes on without us.
						let found: ScanJob | undefined = await readScan(at, job, signal).catch(() => undefined);
						failures = found === undefined ? failures + 1 : 0;
						if (failures >= SCAN_TRIES) {
							// The backend answers, but never for this scan: waiting longer would keep others from starting.
							const there = await readRuns(at, signal).then(
								() => true,
								() => false,
							);
							failures = 0;
							if (there) found = { kind: "lost" };
						}
						if (signal.aborted) return;
						if (found !== undefined && found.kind !== "running") {
							await scan.update((stored) => {
								if (stored.job !== job) return stored; // another one was begun meanwhile
								const message = found.kind === "failed" ? found.message : "";
								const result = found.kind === "done" ? found.result : null;
								return { job: "", scan: { ...stored.scan, state: found.kind, message, result } };
							}, ctx);
						}
					}
					await sleep(now.state === "running" ? SCAN_MS : 60_000, signal, (wake) => {
						wakeScan = wake;
					});
				}
			}

			let starting = false;
			async function beginScan(at: string, what: Parameters<typeof startScan>[1], ctx: Ctx<PiRoamPrincipal>) {
				const begun = {
					folders: [...what.folders],
					startedAt: new Date().toISOString(),
					message: "",
					result: null,
				};
				// Said before it is asked: should the Pi stop now, nobody takes the last scan for this one.
				await scan.update(() => ({ job: "", scan: { ...begun, state: "unclear" } }), ctx);
				const own = live;
				if (own === undefined) throw notRead();
				/** Not with the caller's context, whose page may be closed; and not in the place of another scan or backend's. */
				const note = (job: string, more: { state: "running" | "failed"; message?: string }) =>
					scan.update(
						(now) => (now.scan.startedAt === begun.startedAt ? { job, scan: { ...begun, ...more } } : now),
						own,
					);
				try {
					const job = await startScan(at, what, AbortSignal.timeout(30_000));
					await note(job, { state: "running" });
				} catch (error) {
					const refused = error instanceof BackendFailure ? error.answer : undefined;
					// Without an answer it may have begun: it isn't sent again.
					if (refused === undefined) return;
					const message = refused.words || refused.code || String(refused.status);
					await note("", { state: "failed", message });
				}
			}

			/** Reads the config of the run the table shows, once per run and again until it answered. */
			async function followRunConfig(signal: AbortSignal) {
				let read: RunRef | null = null;
				while (!signal.aborted) {
					const monitor: Monitor | null = feed.monitor.value;
					const at = addressNow();
					if (monitor === null || at === undefined) {
						read = null;
						if (runConfig.value !== null) runConfig.set(null);
					} else if (!sameRun(read, monitor.run)) {
						const { id, dir, name } = monitor.run;
						const yaml = await readConfig(at, { id, dir }, signal).catch((error) =>
							isAway(error) ? undefined : "",
						);
						if (signal.aborted) return;
						if (yaml !== undefined) {
							read = { id, dir };
							const values = configValues(yaml);
							runConfig.set(
								values === undefined || values.size === 0
									? null
									: { run: { id, dir }, name, values: Object.fromEntries(values) },
							);
						}
					}
					await sleep(2000, signal);
				}
			}

			/** What the draft is worked on with; refuses while the backend's config was never read. */
			const ground = (): Ground => {
				const { ground } = known.value;
				if (ground !== undefined) return ground;
				throw invalid("args", "tile-compile: the backend's config has not been read yet", {
					message: messages.message("configNotRead"),
				});
			};
			const reachable = (): string => {
				const at = addressNow();
				if (at !== undefined) return at;
				throw invalid("args", "tile-compile: there is no backend to ask", {
					message: messages.message("noBackend"),
				});
			};
			/** Changes the stored draft by its rules, a refused value in words for the person. */
			const change = async (by: (now: StoredDraft) => StoredDraft, ctx: Parameters<typeof draft.update>[1]) => {
				try {
					const { ground } = known.value;
					const take = (now: StoredDraft) => (ground === undefined ? now : settled(now, ground.current));
					await draft.update((now) => stored(by(take(now))), ctx);
				} catch (error) {
					throw inWords(error);
				}
				return null;
			};
			/**
			 * Takes a config's values into the draft as `read` gives them. Who isn't an owner takes them but those that name
			 * a program: they stay as they were.
			 */
			async function takeIn(
				read: (now: StoredDraft) => ReturnType<typeof withValues>,
				owner: boolean,
				ctx: Parameters<typeof draft.update>[1],
			) {
				let loaded: ReturnType<typeof withValues>;
				let programs: readonly string[] = [];
				await change((now) => {
					loaded = read(now);
					if (loaded === undefined || owner) return loaded?.draft ?? now;
					programs = PROGRAM_KEYS.filter((key) => loaded!.draft.edits[key]?.json !== now.edits[key]?.json);
					const edits = { ...loaded.draft.edits };
					for (const key of programs) {
						const before = now.edits[key];
						if (before === undefined) delete edits[key];
						else edits[key] = before;
					}
					return { ...loaded.draft, edits };
				}, ctx);
				if (loaded === undefined) throw notRead();
				const changed = loaded.changed - programs.length;
				return { changed, unknown: loaded.unknown, programs: [...programs] };
			}
			const confirm = (path: string, value: string, ctx: Parameters<typeof confirmed.update>[1]) =>
				isProgramKey(path) ? confirmed.update((now) => ({ ...now, [path]: value }), ctx) : Promise.resolve();
			const help = new Map<string, { readonly at: number; readonly texts: Promise<Record<string, HelpText>> }>();
			// One save at a time: a second press waits, and finds the draft saved.
			let saving: Promise<unknown> = Promise.resolve();
			const within = (ctx: Context) => ctx.abortSignal ?? AbortSignal.timeout(180_000);

			return {
				config: self.derive([known, draft.value, runConfig], ([now, kept, run]) =>
					configOf(now, taken(now, kept), run),
				),
				draft: self.derive([known, draft.value], ([now, kept]) => {
					const { rev, edits, situations } = taken(now, kept);
					return { rev, edits: { ...edits }, situations: [...situations] };
				}),
				scan: self.derive([scan.value], ([{ scan }]) => scan),
				askAgain: async () => {
					watch.value.retry();
					wakeScan();
					return null;
				},
				catalog: async () => {
					const { ground } = known.value;
					return { stamp: ground?.stamp ?? "", params: [...(ground?.list ?? [])] };
				},
				help: async ({ language }) => {
					const at = addressNow();
					if (at === undefined) return {};
					const key = `${language} ${at}`;
					const kept = help.get(key);
					if (kept !== undefined && Date.now() - kept.at < HELP_MS) return kept.texts;
					// Not the caller's signal: others may wait for the same read.
					const texts = readHelp(at, language, AbortSignal.timeout(30_000)).catch(() => {
						help.delete(key);
						return {};
					});
					help.set(key, { at: Date.now(), texts });
					return texts;
				},
				editParams: async ({ changes, from, owner }, ctx) => {
					const on = ground();
					// What a change would make each program key say; a value taken back says what is saved.
					const named = changes.flatMap(({ path, typed }) => {
						const param = on.params.get(path);
						const read = typed !== null && param && isProgramKey(path) ? readValue(param, typed) : undefined;
						return read?.ok ? [{ path, param: param!, json: read.value.json }] : [];
					});
					await change((now) => {
						const basis = basisOf(now, on.current);
						if (!owner && named.some(({ param, json }) => json !== savedValue(basis, param))) {
							throw programRefused();
						}
						return edited(now, on, changes, from);
					}, ctx);
					// Typed by an owner, it is let through at once; a value taken from elsewhere waits for their word.
					if (owner && from === "hand") {
						for (const { path, json } of named) await confirm(path, String(JSON.parse(json)), ctx);
					}
					return null;
				},
				confirmProgram: async ({ path, value }, ctx) => {
					await confirm(path, value, ctx);
					return null;
				},
				clearDraft: (ctx) => {
					const { current } = ground();
					return change((now) => cleared(now, current), ctx);
				},
				setSituation: ({ situation, on: chosen }, ctx) => {
					const on = ground();
					return change((now) => withSituation(now, on, situation, chosen), ctx);
				},
				loadValues: async ({ preset, owner }, ctx) => {
					const on = ground();
					const yaml = await valuesToLoad(
						preset,
						reachable(),
						known.value.presets,
						feed.monitor.value,
						within(ctx),
					);
					const from = preset === null ? "run" : "preset";
					return takeIn((now) => withValues(now, on, yaml, from), owner, ctx);
				},
				saveTemplate: async ({ name, replace }, ctx) => {
					const { current } = ground();
					const now = draftNow();
					const result = await saveTemplate({
						...{ address: reachable(), draft: now, basis: basisOf(now, current), name, replace },
						confirmed: confirmed.value.value,
						signal: within(ctx),
					});
					// The list of presets has it now.
					if (result.kind === "saved") watch.value.retry();
					return result;
				},
				versions: async (ctx) => {
					const { current } = ground();
					const kept = await readVersions(reachable(), within(ctx));
					// Those of the shared config: a run's are offered where it is resumed.
					return kept
						.filter(({ path }) => path === current.source)
						.map(({ id, at, source }) => ({ id, at, source }));
				},
				restore: async ({ version, owner }, ctx) => {
					const on = ground();
					let yaml = "";
					if (version !== null) {
						try {
							yaml = await readVersion(reachable(), version, within(ctx));
						} catch (error) {
							if (!(error instanceof BackendFailure)) throw error;
							throw invalid("args", "tile-compile: the version can't be read", {
								message: messages.message("valuesNotRead"),
							});
						}
					}
					const from = version === null ? "default" : "preset";
					return takeIn((now) => withWhole(now, on, yaml, from), owner, ctx);
				},
				rebase: ({ theirs }, ctx) => {
					const on = ground();
					return change((now) => rebased(now, on, theirs), ctx);
				},
				browse: async ({ path, files }, ctx) => {
					try {
						return await readFolder(reachable(), path, files, within(ctx));
					} catch (error) {
						if (!(error instanceof BackendFailure)) throw error;
						return { kind: "failed", path: path ?? "", parent: null, items: [] };
					}
				},
				scanLights: async ({ folders: seen, besideRun }, ctx) => {
					const at = reachable();
					if (!besideRun && feed.runs.value.some(({ status }) => status === "running")) {
						throw invalid("args", "tile-compile: a run goes on; a scan beside it slows both", {
							message: messages.message("runGoesOn"),
						});
					}
					// Not read, or not lately: a run may go on that nobody here knows of.
					if (!besideRun && feed.connection.value.state !== "online") {
						throw invalid("args", "tile-compile: the runs could not be read", {
							message: messages.message("runsUnknown"),
						});
					}
					if (starting || scan.value.value.scan.state === "running") {
						throw invalid("args", "tile-compile: a scan goes on", { message: messages.message("scanGoesOn") });
					}
					const form = lights.value.value;
					const { object, framesMin } = form;
					const folders = scanned(form, modeOf(known.value, draftNow()));
					if (folders.length === 0) {
						throw invalid("args", "tile-compile: no folder to scan", { message: messages.message("noInput") });
					}
					if (JSON.stringify([...seen].sort()) !== JSON.stringify([...folders].sort())) {
						throw invalid("args", "tile-compile: the folders are others than the caller saw", {
							message: messages.message("foldersChanged", folders.join(", ")),
						});
					}
					starting = true;
					try {
						await seeThrough(() => beginScan(at, { folders, object, framesMin }, ctx));
					} finally {
						starting = false;
					}
					return null;
				},
				review: (ctx) => reviewDraft(reachable(), watch.value, draftNow, confirmed.value.value, within(ctx)),
				saveConfig: ({ rev }) => {
					const at = reachable();
					const own = live;
					if (own === undefined) throw notRead();
					// Not the caller's context: once begun it is seen through, also when their page closes.
					const save = saving.then(() =>
						saveDraft({
							address: at,
							isThere: () => addressNow() === at,
							watch: watch.value,
							draft: draftNow,
							rev,
							confirmed: confirmed.value.value,
							sending: (sha, edits) => draft.update((now) => stored(sending(now, sha, edits)), own),
							refused: (sha) => draft.update((now) => stored(refused(now, sha)), own),
							saved: (basis) => draft.update((now) => stored(settled(now, basis)), own),
							signal: AbortSignal.timeout(240_000),
						}),
					);
					saving = save.catch(() => {});
					return seeThrough(() => save);
				},
			};
		},
		{ linger: LINGER_MS },
	);
}

/** The stored draft with its last save taken in, if the file shows it. */
const taken = ({ ground }: Known, draft: StoredDraft): StoredDraft =>
	ground === undefined ? draft : settled(draft, ground.current);

/** Cast: the rules hand out read-only values, the store's type has none; it takes them as they are. */
const stored = (draft: StoredDraft) => draft as KeptDraft;

const notRead = () =>
	invalid("args", "tile-compile: these values could not be read", { message: messages.message("valuesNotRead") });

function inWords(error: unknown): unknown {
	if (!(error instanceof DraftRefusal)) return error;
	const { path, why } = error;
	const allowed = "allowed" in why ? why.allowed : "";
	return invalid("args", error.message, { message: messages.message("valueRefused", path, why.kind, allowed) });
}

/** The YAML of a preset the backend listed, or of the shown run. */
async function valuesToLoad(
	preset: string | null,
	address: string,
	presets: readonly Preset[],
	monitor: Monitor | null,
	signal: AbortSignal,
): Promise<string> {
	try {
		if (preset === null) {
			if (monitor === null) throw notRead();
			return await readConfig(address, { id: monitor.run.id, dir: monitor.run.dir }, signal);
		}
		// By its name alone: the backend reads any file it is given the path of.
		const listed = presets.find(({ name }) => name === preset);
		if (listed === undefined) throw notRead();
		return (await readCurrent(address, signal, listed.path)).yaml;
	} catch (error) {
		throw error instanceof BackendFailure ? notRead() : error;
	}
}

function modeOf({ ground }: Known, draft: StoredDraft): string {
	const path = "data.color_mode";
	const param = ground?.params.get(path);
	if (ground === undefined || param === undefined) return "";
	const json =
		draft.edits[path]?.json ?? configValues(basisOf(draft, ground.current).yaml)?.get(path) ?? param.fallback;
	return String(JSON.parse(json));
}

function configOf(known: Known, draft: StoredDraft, run: RunConfig): Config {
	const { state, problem, ground, presets } = known;
	const names = presets.map(({ name }) => name);
	if (ground === undefined) {
		return { state, problem, source: "", stamp: "", values: {}, unknown: [], foreign: null, presets: names, run };
	}
	const foreign = foreignChanges(draft, ground.current);
	const values = configValues(basisOf(draft, ground.current).yaml);
	const mine = [...(values ?? [])];
	return {
		// A file that is no config can't be edited value by value.
		state: values === undefined ? "failed" : state,
		problem: values === undefined && problem === "none" ? "badAnswer" : problem,
		source: ground.current.source,
		stamp: ground.stamp,
		values: Object.fromEntries(mine.filter(([path]) => ground.params.has(path))),
		unknown: mine.flatMap(([path]) => (ground.params.has(path) ? [] : [path])),
		foreign: foreign.length === 0 ? null : foreign,
		presets: names,
		run,
	};
}
