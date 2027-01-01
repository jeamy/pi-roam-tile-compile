// The feed as an object of the server: it lives while someone has the table open and a little longer, so that a reload
// finds the run's connection still there.
import { defaultAddress } from "./backend/address.ts";
import { BackendFailure } from "./backend/failure.ts";
import type { RunRef } from "./contract.ts";
import { Feed, NOTHING } from "./feed.ts";
import { messages } from "./messages.ts";
import { AddressValue, ChoiceValue, TableFeed } from "./own.server.ts";
import { whileThere } from "./released.ts";
import { fileAt, filesOf, logOf, openFolder } from "./run-files.ts";
import { type Ctx, type FacetHost, invalid, type PiRoamPrincipal } from "./shell/objects.ts";

const LINGER_MS = 10_000;

export function serveFeed(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TableFeed,
		({ table }, self) => {
			const address = AddressValue.at(self, table);
			const choice = ChoiceValue.at(self, table);
			const connection = self.writable(NOTHING.connection);
			const runs = self.writable(NOTHING.runs);
			const monitor = self.writable(NOTHING.monitor);
			const measures = self.writable(NOTHING.measures);
			const comparison = self.writable(NOTHING.comparison);
			const protocol = self.writable(NOTHING.protocol);
			const endings = self.writable(NOTHING.endings);
			const against = self.writable(NOTHING.against);
			const feed = self.open(
				async () => {
					// `stop` comes before the attempt ends: nothing is set after it.
					const opened: Feed = new Feed(
						whileThere(
							(part) => {
								if (part.connection !== undefined) connection.set(part.connection);
								if (part.runs !== undefined) runs.set(part.runs);
								if (part.monitor !== undefined) monitor.set(part.monitor);
								if (part.measures !== undefined) measures.set(part.measures);
								if (part.comparison !== undefined) comparison.set(part.comparison);
								if (part.protocol !== undefined) protocol.set(part.protocol);
								if (part.endings !== undefined) endings.set(part.endings);
								if (part.against !== undefined) against.set(part.against);
							},
							() => opened.stop(),
						),
					);
					opened.setChoice(choice.value.value);
					opened.setAddress(address.value.value || defaultAddress());
					return opened;
				},
				(opened) => opened.stop(),
			);
			self.on(address.value, ({ value }) => feed.value.setAddress(value || defaultAddress()));
			self.on(choice.value, ({ value }) => feed.value.setChoice(value));
			const within = (ctx: Ctx) => ctx.abortSignal ?? AbortSignal.timeout(180_000);
			/** A read of a listed run's files; null where the table lists no such run. */
			const ofRun = async <T>(run: RunRef, act: (address: string) => Promise<T>): Promise<T | null> => {
				if (!feed.value.lists(run)) return null;
				try {
					return await act(feed.value.address);
				} catch (error) {
					if (!(error instanceof BackendFailure)) throw error;
					throw invalid("args", "tile-compile: the run's files can't be read", {
						message: messages.message("valuesNotRead"),
					});
				}
			};
			return {
				connection: self.derive([connection], ([value]) => value),
				runs: self.derive([runs], ([value]) => value),
				monitor: self.derive([monitor], ([value]) => value),
				measures: self.derive([measures], ([value]) => value),
				comparison: self.derive([comparison], ([value]) => value),
				protocol: self.derive([protocol], ([value]) => value),
				endings: self.derive([endings], ([value]) => value),
				rawEvent: ({ run, event }) => feed.value.raw(run, event),
				against: self.derive([against], ([value]) => value),
				// As every value of the feed: made anew, never changed in place.
				frames: async () => feed.value.frames(),
				askAgain: async () => {
					feed.value.retry();
					return null;
				},
				listed: async ({ run }) => {
					if (feed.value.lists(run)) return null;
					throw invalid("args", "tile-compile: the backend lists no such run", {
						message: messages.message("noSuchRun"),
					});
				},
				file: async ({ of, key }) => (await feed.value.file(of, key)) ?? null,
				runFiles: async ({ run }, ctx) => (await ofRun(run, (at) => filesOf(at, run, within(ctx)))) ?? [],
				runFileAt: async ({ run, path }, ctx) => ofRun(run, (at) => fileAt(at, run, path, within(ctx))),
				runLog: async ({ run }, ctx) => ofRun(run, (at) => logOf(at, run, within(ctx))),
				openFolder: async ({ run }, ctx) => (await ofRun(run, (at) => openFolder(at, run, within(ctx)))) === true,
			};
		},
		{ linger: LINGER_MS },
	);
}
