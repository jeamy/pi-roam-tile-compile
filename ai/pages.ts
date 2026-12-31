// The AI as a page holds it: `AiTalk` for an Admin of the Pi, `AiSettings` for an owner. Whatever costs money or changes
// something at the backend asks for the caller's right once more as it is called.
import { type FacetHost, type PiRoamPrincipal, partyKey } from "@earendil-works/pi-roam/v1";
import { admitOwner, callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import { asPiAdmin, checkPiAdmin, isOwner } from "../admin.ts";
import { defaultAddress, isLocal } from "../backend/address.ts";
import { BackendFailure, problemOf } from "../backend/failure.ts";
import { AddressValue } from "../own.server.ts";
import { sleep } from "../sleep.ts";
import { admitAsker } from "./access.ts";
import {
	codeOf,
	exclude,
	probe,
	readLearned,
	readModels,
	readSettings,
	readSnapshot,
	readSnapshots,
	writeKey,
	writeSettings,
} from "./calls.ts";
import type { Changed, Seen } from "./model.ts";
import { inWords, reachableAt } from "./object.ts";
import { TableAi } from "./own.server.ts";
import { AiSettings, AiTalk } from "./own.ts";

/** How often what was spent and the open cards are read while someone looks. It asks no model. */
const POLL_MS = 30_000;

export function serveAiPages(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AiTalk,
		({ table }, principal, _admitted, self) => {
			const ai = self.get(TableAi, { table });
			const address = AddressValue.at(self, table);
			const at = () => reachableAt(address.value.value || defaultAddress());
			const by = principal.kind === "person" ? partyKey({ kind: "person", person: principal.person }) : "";
			self.onLive(async (ctx) => {
				const signal = ctx.abortSignal ?? new AbortController().signal;
				await sleep(POLL_MS, signal);
				while (!signal.aborted) {
					await ai.poll(ctx).catch(() => {});
					await sleep(POLL_MS, signal);
				}
			});
			const within = (signal: AbortSignal | undefined) => signal ?? AbortSignal.timeout(60_000);
			return {
				brief: self.derive([ai.brief], ([value]) => value),
				reach: self.derive([ai.reach], ([value]) => value),
				setup: self.derive([ai.setup], ([value]) => value),
				usage: self.derive([ai.usage], ([value]) => value),
				talk: self.derive([ai.talk], ([value]) => value),
				answer: self.derive([ai.answer], ([value]) => value),
				refresh: (ctx) => ai.refresh(ctx),
				look: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return ai.look(args, ctx);
				},
				ask: (question, ctx) => asPiAdmin(ctx, (caller) => ai.ask({ question, by, caller }, ctx)),
				stop: (ctx) => ai.stop(ctx),
				settle: (ctx) => ai.settle(ctx),
				find: (args, ctx) => ai.find(args, ctx),
				open: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return ai.open(args, ctx);
				},
				remove: (args, ctx) => asPiAdmin(ctx, (caller) => ai.remove({ ...args, caller }, ctx)),
				take: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return ai.take({ ...args, owner: await isOwner(callerOfPrincipal(principal), ctx) }, ctx);
				},
				apply: (args, ctx) => asPiAdmin(ctx, (caller) => ai.apply({ ...args, caller }, ctx)),
				dismiss: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return ai.dismiss(args, ctx);
				},
				learned: (ctx) => readLearned(at(), within(ctx.abortSignal)).catch(inWords),
				snapshots: ({ uid }, ctx) => readSnapshots(at(), uid, within(ctx.abortSignal)).catch(inWords),
				snapshot: ({ uid, id }, ctx) => readSnapshot(at(), uid, id, within(ctx.abortSignal)).catch(inWords),
				exclude: async ({ uid, why }, ctx) => {
					await checkPiAdmin(ctx);
					await exclude(at(), uid, why, AbortSignal.timeout(20_000)).catch(inWords);
					return null;
				},
			};
		},
		{ admit: admitAsker },
	);

	host.serve(
		AiSettings,
		({ table }, _principal, _admitted, self) => {
			const ai = self.get(TableAi, { table });
			const address = AddressValue.at(self, table);
			const addressNow = () => reachableAt(address.value.value || defaultAddress());
			const late = () => AbortSignal.timeout(60_000);
			/**
			 * The backend the settings were `seen` at, while the table asks it and they are the same there. Whatever follows
			 * goes to this very address, wherever the table is turned meanwhile. The backend keeps no version of its
			 * settings: between this read and what is sent then, a change there goes unseen.
			 */
			const sameAt = async (seen: Seen): Promise<string | undefined> => {
				if (seen.backend !== addressNow()) return undefined;
				const { stamp } = await readSettings(seen.backend, late()).catch(inWords);
				return stamp === seen.stamp ? seen.backend : undefined;
			};
			const MOVED: Changed = { kind: "moved", words: "" };
			/** Carries a change out once; only an answer that says no is a no. */
			const carry = async (
				seen: Seen,
				act: (at: string) => Promise<unknown>,
				ctx: Parameters<typeof ai.poll>[0],
			): Promise<Changed> => {
				const at = await sameAt(seen);
				if (at === undefined) return MOVED;
				try {
					await act(at);
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					const { answer } = error;
					if (answer === undefined) return { kind: "unclear", words: "" };
					return { kind: "refused", words: answer.words || answer.code || String(answer.status) };
				}
				// Everyone at the table asks with what is set now.
				await ai.poll(ctx);
				return { kind: "saved", words: "" };
			};
			return {
				read: () => readSettings(addressNow(), late()).catch(inWords),
				change: ({ seen, change }, ctx) => carry(seen, (at) => writeSettings(at, change, late()), ctx),
				setKey: async ({ seen, offer, key }, ctx) => {
					const typed = key.trim();
					if (typed === "") return { kind: "refused", words: "" };
					if (seen.backend !== addressNow()) return MOVED;
					if (!isLocal(seen.backend)) return { kind: "notLocal", words: "" };
					return carry(seen, (at) => writeKey(at, offer, typed, late()), ctx);
				},
				removeKey: ({ seen, offer }, ctx) => carry(seen, (at) => writeKey(at, offer, null, late()), ctx),
				models: async ({ seen, offer }) => {
					try {
						const at = await sameAt(seen);
						if (at === undefined) return { ...NOT_THERE, models: [] };
						return await readModels(at, offer, late());
					} catch (error) {
						return { ...refusal(error), models: [] };
					}
				},
				probe: async ({ seen, offer, model, confirmed }, ctx) => {
					if (!confirmed) return { ok: false, code: "NOT_CONFIRMED", words: "", ms: 0 };
					const at = await sameAt(seen);
					if (at === undefined) return { ...NOT_THERE, ms: 0 };
					try {
						return await probe(at, offer, model, late());
					} catch (error) {
						return { ...refusal(error), ms: 0 };
					} finally {
						await ai.poll(ctx);
					}
				},
			};
		},
		// A traced call would keep its arguments, a key among them.
		{ admit: admitOwner, untraced: true },
	);
}

const NOT_THERE = { ok: false, code: "MOVED", words: "" };

function refusal(error: unknown): { ok: false; code: string; words: string } {
	if (!(error instanceof BackendFailure)) throw error;
	return { ok: false, code: codeOf(error) || problemOf(error), words: error.answer?.words ?? "" };
}
