// What every kind of card shares: the calls behind its presses, and what a press came to.
import { ErrorLine, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import desk from "../tiles/desk.module.css";
import type { Applied } from "./model.ts";
import { AiTalk } from "./own.ts";
import { useAi, type useAiWords } from "./state.tsx";

const NONE = [] as const;

/** What a press on a card came to. */
export type Said = { readonly good: boolean; readonly words: string };

export function useTalk() {
	const hold = useHeld(AiTalk, useAi().where, NONE);
	const held = hold.kind === "ready" ? hold.held : undefined;
	return { calls: held?.plain, action: useAction(held) };
}

export function Outcome({ said, error }: { readonly said: Said | undefined; readonly error: string | undefined }) {
	return (
		<>
			{said !== undefined && (
				<output className={said.good ? desk.good : desk.warning} data-card-said="">
					{said.words}
				</output>
			)}
			<ErrorLine text={error} />
		</>
	);
}

export function appliedWords(a: ReturnType<typeof useAiWords>, { kind, code, words }: Applied): Said {
	const good = kind === "applied" || kind === "dismissed";
	if (kind === "notWaiting") return { good, words: a("cardNow", code) };
	return { good, words: `${a("appliedAs", kind)} ${a("failed", code, words)}`.trim() };
}
