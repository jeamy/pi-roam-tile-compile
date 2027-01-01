// The live editor as an object of the server: the table's steps and the backend's session for them, one for everyone at
// the table. Who may ask for what is `server.ts`'s to say.

import { defaultAddress } from "../backend/address.ts";
import { readActive } from "../backend/resume.ts";
import { sameRun } from "../contract.ts";
import { AddressValue, TableFeed } from "../own.server.ts";
import type { Ctx, FacetHost, PiRoamPrincipal } from "../shell/objects.ts";
import { Holds, keeperOf } from "../shell/orders.ts";
import { checkCaller } from "../shell/rights.ts";
import { editorSeat } from "../shell/seat.ts";
import { CLOSED, type EditedRun, type Editor, edgeFor, isComputed, type KeptEditor, keptText } from "./model.ts";
import { EditorValue, TableEditor } from "./own.ts";
import { isUnclear, sourceOf } from "./result.ts";
import { EditorSession, type Guard, type Result, type Standing } from "./session.ts";
import { claim, note } from "./writing.ts";

/** The session is ended this long after the last one left: a reload or a locked phone doesn't cost it. */
const LINGER_MS = 300_000;
/** For how long a run's log is waited for. */
const LOG_MS = 10_000;

export function serveEditor(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TableEditor,
		({ table }, self) => {
			const address = AddressValue.at(self, table);
			const kept = EditorValue.at(self, table);
			const feed = self.get(TableFeed, { table });
			const editor = self.writable(CLOSED);
			const addressNow = () => address.value.value || defaultAddress();
			const holds = self.get(Holds, {});
			const keeper = keeperOf(holds);
			/** Stands for this editor among all of the Pi. */
			const whose = {};
			const seat = editorSeat(self);
			const guard: Guard = {
				claim: async (run, signal, reads) => {
					const asking = { address: addressNow() ?? "", holds, signal };
					return claim({ whose, run, ...(reads === undefined ? {} : { reads }) }, asking, live!);
				},
				note: (run, state) => note(whose, addressNow() ?? "", run?.dir ?? "", state),
			};
			const standingOf = async (run: EditedRun, signal: AbortSignal): Promise<Standing> => {
				// A resume may have been sent, or begun, that the run's own status doesn't tell yet.
				const [active, sent] = await Promise.all([
					readActive(addressNow() ?? "", run, signal),
					live !== undefined && keeper.isOpen(run.dir, live),
				]);
				const monitor = feed.monitor.value;
				const listed = feed.runs.value.filter(({ status }) => status === "running");
				const shown = monitor !== null && sameRun(monitor.run, run) ? monitor : null;
				const own = active.some(({ own, alike }) => own || alike) || listed.some((one) => sameRun(one, run));
				return {
					computing: own || (shown !== null && isComputed(shown)),
					sent: sent && !own,
					runs: own || sent || active.length > 0 || listed.length > 0,
					source: shown === null ? undefined : sourceOf(shown, feed.protocol.value),
				};
			};
			// Stored in the object's own name: a command is seen through, whoever asked for it left the page.
			let live: Ctx<PiRoamPrincipal> | undefined;
			let at: string | undefined;
			const session = new EditorSession(
				(now) => editor.set(now),
				async (now, before) => {
					if (live === undefined) throw new Error("tile-compile: the editor isn't there yet");
					let other: KeptEditor | undefined;
					await kept.update((current) => {
						// Another page wrote since: it is told, and nothing is written over it.
						other =
							seat !== undefined && keptText(current) !== keptText(before)
								? structuredClone(current)
								: undefined;
						// Cast: the session hands out read-only lists, the store's type has none.
						return other === undefined ? (now as KeptEditor) : current;
					}, live);
					return other;
				},
				standingOf,
				guard,
				seat && { ...seat, stored: () => kept.value.value },
			);
			let ready: () => void = () => {};
			const started = new Promise<void>((resolve) => {
				ready = resolve;
			});
			self.onLive(async (ctx) => {
				live = ctx;
				at = addressNow();
				session.start(at, kept.value.value);
				ready();
				await new Promise<void>((resolve) => ctx.abortSignal?.addEventListener("abort", () => resolve()));
				await session.leave();
			});
			if (seat !== undefined) self.on(kept.value, () => session.follow());
			self.on(address.value, () => {
				// Called with the address of the start too. The steps are of a run of the other backend.
				if (live === undefined || addressNow() === at) return;
				at = addressNow();
				void session.move(at).catch(() => {});
			});
			/** The shown run with its result. Its log may still be read: that is waited for, as it tells which result it is. */
			const result = async (): Promise<Result | undefined> => {
				for (const end = Date.now() + LOG_MS; Date.now() < end && reads(); )
					await new Promise((done) => setTimeout(done, 50));
				const monitor = feed.monitor.value;
				const source = sourceOf(monitor, feed.protocol.value);
				return monitor === null || source === undefined ? undefined : { run: monitor.run, source };
			};
			const reads = () => {
				const monitor = feed.monitor.value;
				return (
					monitor?.state === "ended" &&
					monitor.picture !== null &&
					sourceOf(monitor, feed.protocol.value) === undefined
				);
			};
			const shown =
				seat === undefined
					? editor
					: self.derive([editor, seat.value], ([now, { device }]) => ({
							...now,
							elsewhere: now.phase === "open" && !seat.isMine() ? device : null,
						}));
			return {
				editor: self.derive([shown, feed.monitor, feed.protocol], ([now, monitor, protocol]) => {
					const source = sourceOf(monitor, protocol);
					return source === undefined ? now : { ...now, offer: offerOf(now, monitor!.run, source) };
				}),
				order: async ({ order, caller }) => {
					await started;
					return session.order(order, "sure" in order ? await result() : undefined, () => checkCaller(caller));
				},
				look: async ({ args: { seen, step, edge }, caller }) => {
					await started;
					return session.look(seen, step, () => checkCaller(caller), edgeFor(edge ?? Number.POSITIVE_INFINITY));
				},
				suggest: async ({ args: { seen, command }, caller }) => {
					await started;
					return { step: await session.suggest(seen, command, () => checkCaller(caller)) };
				},
				session: async () => {
					await started;
					return session.session;
				},
				aiActs: async ({ acts }) => {
					await started;
					session.aiActs(acts);
					return null;
				},
				heard: async () => {
					await started;
					await session.heard();
					return null;
				},
				aiWants: async ({ session: of, step, command, caller }) => {
					await started;
					await session.aiWants(of, step === null ? { command } : { step }, () => checkCaller(caller));
					return null;
				},
				picture: async ({ key }) => (await session.picture(key)) ?? null,
			};
		},
		{ linger: LINGER_MS },
	);
}

/** What the shown `run` with its result `source` is to the picture being edited. */
function offerOf({ run, source: own }: Editor, shown: EditedRun, source: string): Editor["offer"] {
	if (isUnclear(source)) return "unclear";
	if (run === null) return "none";
	if (!sameRun(run, shown)) return "other";
	return source === own ? "none" : "same";
}
