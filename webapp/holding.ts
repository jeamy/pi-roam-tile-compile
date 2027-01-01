// How the page holds objects of its own host, and says what one of them refused.
import { type Contract, hostLanguage, isChordError, type Reference, renderMessage } from "@earendil-works/chord";
import { useHost, useWatch } from "@earendil-works/chord/react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { NotSaved } from "./backend.ts";
import { webMessages } from "./messages.ts";
import { BACKGROUND_CONTEXT } from "./shell/objects.ts";

/** The table as this page holds it, for what it may do although it only reads. */
export const ownView: { table: unknown } = { table: undefined };

type Ref = Reference<Contract>;
type State = Ref["state"]["value"];

export function useReference(type: Contract, params: object | undefined) {
	const host = useHost();
	const [ref, setRef] = useState<Ref>();
	const key = params === undefined ? undefined : JSON.stringify(params);
	useEffect(() => {
		if (key === undefined) return;
		const held = host.hold(type, JSON.parse(key), BACKGROUND_CONTEXT) as Ref;
		setRef(held);
		return () => {
			setRef(undefined);
			held.release();
		};
	}, [host, type, key]);
	const state = useWatch(ref?.state) as State | undefined;
	return { ref, state: ref === undefined ? undefined : state };
}

const EMPTY = {};
type Watched = { readonly value: unknown; watch(context: unknown): Promise<Watch> };
type Watch = {
	readonly value: unknown;
	start(on: () => Promise<void>): void;
	stop(): Promise<void>;
};
/** The states `names` of `ref`, undefined until each is there. Changes of one moment come together. */
export function useStates(ref: unknown, names: readonly string[]): Readonly<Record<string, unknown>> | undefined {
	const [all, setAll] = useState<{ readonly of: unknown; readonly values: Readonly<Record<string, unknown>> }>();
	const key = names.join(" ");
	useEffect(() => {
		if (ref === undefined || key === "") return;
		const asked = key.split(" ");
		const now: Record<string, unknown> = {};
		const watches: Watch[] = [];
		let isOver = false;
		let isTold = false;
		const tell = () => {
			if (isTold) return;
			isTold = true;
			queueMicrotask(() => {
				isTold = false;
				if (!isOver && asked.every((name) => Object.hasOwn(now, name))) setAll({ of: ref, values: { ...now } });
			});
		};
		for (const name of asked) {
			// Cast: a state of the contract, by its name.
			const member = (ref as Readonly<Record<string, Watched>>)[name]!;
			const begin = async () => {
				const watch = await member.watch(BACKGROUND_CONTEXT);
				if (isOver) return watch.stop();
				watches.push(watch);
				now[name] = watch.value;
				tell();
				watch.start(async () => {
					now[name] = member.value;
					tell();
				});
			};
			void begin().catch((error: unknown) => console.error("tile-compile", name, error));
		}
		return () => {
			isOver = true;
			for (const watch of watches) void watch.stop();
		};
	}, [ref, key]);
	if (key === "") return EMPTY;
	return all !== undefined && all.of === ref ? all.values : undefined;
}

/** Why something was refused, in the reader's words. */
export function useErrorText(): (error: unknown) => string {
	const host = useHost();
	const spoken = hostLanguage(host);
	const language = useSyncExternalStore(spoken.subscribe, spoken.read);
	return useCallback(
		(error) => {
			const say = (message: unknown) =>
				language === undefined ? "" : renderMessage(message as Parameters<typeof renderMessage>[0], language);
			if (error instanceof NotSaved) return say(webMessages.message("notSaved", error.why));
			if (isChordError(error)) {
				const { message } = (error.details ?? {}) as { readonly message?: unknown };
				if (message !== undefined) return say(message);
			}
			return error instanceof Error ? error.message : String(error);
		},
		[language],
	);
}
