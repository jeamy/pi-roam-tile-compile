// The previews on the server: asked for by an Admin of the Pi, computed one at a time, and shown to everyone at the table.
// They change neither the run nor a config.

import { defaultAddress } from "../backend/address.ts";
import { BackendFailure } from "../backend/failure.ts";
import { readConfig } from "../backend/http.ts";
import { readValue } from "../config/values.ts";
import { configValues } from "../config/yaml.ts";
import { sameRun } from "../contract.ts";
import { messages } from "../messages.ts";
import { AddressValue, TableDesk, TableFeed } from "../own.server.ts";
import { type Ctx, type FacetHost, invalid, type PiRoamPrincipal } from "../shell/objects.ts";
import { createHash } from "../shell/runtime.ts";
import { type Picture, renderBackground, renderStretch } from "./calls.ts";
import { atGate } from "./gate.ts";
import { NO_PREVIEWS, type Previews, type RenderArgs, type Rendered, type Shown } from "./model.ts";
import { TablePreview } from "./own.ts";
import { readsOf } from "./params.ts";

const LINGER_MS = 60_000;
/** The pictures kept besides those of the previews shown: some looks back, for a page that still shows one. */
const KEPT = 12;

export function servePreviews(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TablePreview,
		({ table }, self) => {
			const address = AddressValue.at(self, table);
			const feed = self.get(TableFeed, { table });
			const desk = self.get(TableDesk, { table });
			const previews = self.writable<Previews>(NO_PREVIEWS);
			const pictures = new Map<string, Picture>();
			let over = false;
			self.onLive(async (ctx) => {
				ctx.abortSignal?.addEventListener("abort", () => {
					over = true;
				});
			});
			const tell = (part: Partial<Previews>) => {
				if (!over) previews.set({ ...previews.value, ...part });
			};
			// Another backend's runs are others, whatever they are called.
			self.on(address.value, () => {
				pictures.clear();
				tell(NO_PREVIEWS);
			});

			const keep = (key: string, picture: Picture): string => {
				pictures.delete(key);
				pictures.set(key, picture);
				return key;
			};
			/** Drops the oldest beyond `KEPT`, never one that a shown preview names, of whichever kind. */
			const drop = () => {
				const { bge, hms } = previews.value;
				const shown = new Set([bge, hms].flatMap((one) => (one ? [one.before, one.after, one.model] : [])));
				const others = [...pictures.keys()].filter((key) => !shown.has(key));
				for (const key of others.slice(0, Math.max(0, others.length - KEPT))) pictures.delete(key);
			};

			/** Why nothing may be computed now, undefined when it may. */
			function obstacle({ run, besideRun }: RenderArgs): Rendered["kind"] | undefined {
				const monitor = feed.monitor.value;
				if (monitor === null || !sameRun(monitor.run, run)) return "notShown";
				// Its files are being replaced.
				if (monitor.state !== "ended") return "own";
				const others = feed.runs.value.some((one) => one.status === "running" && !sameRun(one, run));
				return others && !besideRun ? "beside" : undefined;
			}

			/** The run's own values of all the preview reads, and with what is looked at in their place. */
			async function valuesOf({ kind, run, values }: RenderArgs, at: string, signal: AbortSignal, ctx: Ctx) {
				const { params } = await desk.catalog(ctx);
				const known = new Map(params.map((param) => [param.path, param]));
				const reads = new Set(readsOf(kind));
				const own = configValues(await readConfig(at, run, signal)) ?? new Map<string, string>();
				const before: Record<string, string> = {};
				for (const path of reads) {
					const json = own.get(path) ?? known.get(path)?.fallback;
					if (json !== undefined) before[path] = json;
				}
				const after = { ...before };
				for (const [path, typed] of Object.entries(values)) {
					const param = known.get(path);
					const read = param && readValue(param, typed);
					if (!reads.has(path) || read === undefined || !read.ok) {
						const why = read === undefined || read.ok ? { kind: "unknown", allowed: "" } : read.why;
						throw invalid("args", `tile-compile: ${path} can't be looked at so`, {
							message: messages.message("valueRefused", path, why.kind, "allowed" in why ? why.allowed : ""),
						});
					}
					after[path] = read.value.json;
				}
				return { before, after };
			}

			/** Computes and shows a preview; answers its id, `""` when another backend was set meanwhile. */
			async function compute(
				{ kind, run: { id, dir } }: RenderArgs,
				at: string,
				before: Record<string, string>,
				after: Record<string, string>,
			): Promise<string> {
				const run = { id, dir };
				const { modified, name } = feed.monitor.value!.run;
				const began = Date.now();
				// Not the caller's signal: the backend goes on computing anyway, and others may look at it.
				const ask = (values: Record<string, string>) => ({
					...{ address: at, run, values, signal: AbortSignal.timeout(200_000) },
				});
				const keyOf = (what: string, values: unknown) =>
					createHash("sha256")
						.update(JSON.stringify([run, modified, kind, what, values]))
						.digest("base64url")
						.slice(0, 32);
				const about = () => ({
					...{ id: keyOf("id", [after, began]), run, runName: name, modified },
					...{ at: new Date().toISOString(), seconds: (Date.now() - began) / 1000, values: after },
				});
				let shown: Shown;
				if (kind === "bge") {
					const first = keyOf("before", null);
					const made = await renderBackground(ask(after), pictures.get(first));
					shown = {
						...about(),
						...made.told,
						before: keep(first, made.before),
						after: keep(keyOf("after", after), made.after),
						model: keep(keyOf("model", after), made.model),
						...{ width: made.after.width, height: made.after.height },
					};
				} else {
					// Both as the preview makes them: the run's own picture is stretched at its full size.
					const first = keyOf("after", before);
					const own = pictures.get(first) ?? (await renderStretch(ask(before))).picture;
					const { picture, told } = await renderStretch(ask(after));
					shown = {
						...about(),
						...told,
						before: keep(first, own),
						after: keep(keyOf("after", after), picture),
						...{ model: "", width: picture.width, height: picture.height },
					};
				}
				// Another backend was set meanwhile.
				if ((address.value.value || defaultAddress()) !== at) return "";
				tell({ [kind]: shown });
				drop();
				return shown.id;
			}

			async function render(args: RenderArgs, ctx: Ctx): Promise<Rendered> {
				const answer = (kind: Rendered["kind"], words = "", id = ""): Rendered => ({ kind, words, id });
				const at = address.value.value || defaultAddress();
				if (at === undefined) return answer("away");
				const { kind } = args;
				const first = obstacle(args);
				if (first !== undefined) return answer(first);
				try {
					const { before, after } = await valuesOf(args, at, AbortSignal.timeout(30_000), ctx);
					const done = await atGate(at, `${table} ${kind}`, async () => {
						// It may have waited long.
						const now = obstacle(args);
						if (now !== undefined) return answer(now);
						tell({ busy: kind });
						try {
							return answer("done", "", await compute(args, at, before, after));
						} finally {
							tell({ busy: "" });
						}
					});
					return done ?? answer("old");
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					const { answer: said, problem } = error;
					if (said === undefined) return answer(problem === "badAnswer" ? "refused" : "away");
					return answer("refused", said.words || said.code || String(said.status));
				}
			}

			return {
				previews: self.derive([previews], ([value]) => value),
				render: (args, ctx) => render(args, ctx),
				picture: async ({ key }) => pictures.get(key)?.bytes ?? null,
			};
		},
		{ linger: LINGER_MS },
	);
}
