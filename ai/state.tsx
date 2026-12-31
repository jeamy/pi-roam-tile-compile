// The AI on the page: whom it is there for, the question being written, and the way to it from the other tiles. What is
// written is this page's own until it is sent; the conversation is the table's.
import { PI_WORKSPACE, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Hold, useAction, useHeld, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import type { TableId } from "../contract.ts";
import type { CardActs } from "./acting.ts";
import { aiMessages } from "./messages.ts";
import type { Brief, Looked, Subject } from "./model.ts";
import { AiTalk } from "./own.ts";

export const useAiWords = () => useMessages(aiMessages).t;
export type AiWords = ReturnType<typeof useAiWords>;

type Where = { readonly pi: WorkspaceId; readonly workspace: WorkspaceId; readonly table: TableId };

/** What a question is about, with what the backend found for it, undefined while it looks. */
export type About = { readonly subject: Subject; readonly title: string; readonly looked: Looked | undefined };
export type Draft = {
	readonly text: string;
	readonly about: About | null;
	/** The question's name: the same however often Send is pressed. */
	readonly once: string;
	/** The address of the backend it was begun for, `""` while it is empty: it isn't sent to another one unasked. */
	readonly backend: string;
};
const newDraft = (): Draft => ({ text: "", about: null, once: uuidv7(), backend: "" });

/** Takes something of another tile into the question: what the backend knows by itself, and words the person can edit. */
export type AskAbout = (what: { subject: Subject | null; title: string; text?: string }) => void;

type Ai = {
	/** Undefined for whoever may not use it, and until it is known. */
	readonly where: Where | undefined;
	readonly acts: CardActs;
	/** The address of the backend the table asks. */
	readonly backend: string;
	readonly draft: Draft;
	readonly edit: (by: (now: Draft) => Draft) => void;
	readonly renew: () => void;
	/** Has the backend look at the subject (again). */
	readonly look: (about: Omit<About, "looked">) => void;
	/** Why a look failed on its way, `""` when it didn't. */
	readonly lookError: string;
	readonly looking: boolean;
};

const AiContext = createContext<Ai | undefined>(undefined);
const AskContext = createContext<AskAbout | undefined>(undefined);

export function useAi(): Ai {
	const ai = useContext(AiContext);
	if (ai === undefined) throw new Error("tile-compile: a part of the AI outside the table");
	return ai;
}
/** Undefined where nobody may ask. */
export const useAskAbout = () => useContext(AskContext);

const INFO = ["info"] as const;
const NONE = [] as const;
const BRIEF = ["brief"] as const;

export type AiAt = { readonly where: Where | undefined; readonly brief: Brief | undefined; readonly refused: boolean };

/** What the table itself shows of the AI: seldom something new. `admin`: whether the reader is an Admin of the Pi. */
export function useAiAt(workspace: WorkspaceId, table: TableId, admin: boolean): AiAt {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const id = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const where = useMemo(
		() => (admin && id !== undefined ? { pi: id, workspace, table } : undefined),
		[admin, id, workspace, table],
	);
	const hold = useHeld(AiTalk, where, BRIEF);
	return {
		where,
		brief: hold.kind === "ready" ? hold.held.data.brief : undefined,
		refused: hold.kind === "unavailable" || (pi.kind === "ready" && !admin),
	};
}

export function AiProvider(props: {
	readonly at: AiAt;
	readonly acts?: CardActs;
	/** The address of the backend the table asks. */
	readonly backend: string;
	/** Opens the AI large. */
	readonly onOpen: () => void;
	readonly children: ReactNode;
}) {
	const { at, acts = NO_ACTS, backend, onOpen, children } = props;
	const { where, brief } = at;
	const conversation = brief?.conversation ?? "";
	const t = useAiWords();
	const [draft, setDraft] = useState(newDraft);
	const edit = useCallback(
		(by: (now: Draft) => Draft) =>
			setDraft((now) => {
				const next = by(now);
				const isEmpty = next.text.trim() === "" && next.about === null;
				return { ...next, backend: isEmpty ? "" : next.backend || backend };
			}),
		[backend],
	);
	const hold = useHeld(AiTalk, where, NONE);
	const talk = hold.kind === "ready" ? hold.held.plain : undefined;
	const looking = useAction(hold.kind === "ready" ? hold.held : undefined);
	const { overlap } = looking;
	const language = t("language") === "de" ? "de" : "en";
	const look = useCallback(
		(about: Omit<About, "looked">) => {
			edit((now) => ({ ...now, about: { ...about, looked: undefined } }));
			if (talk === undefined) return;
			void overlap((ctx) => talk.look({ subject: about.subject, conversation, language }, ctx)).then((result) => {
				edit((now) => {
					// Another subject by now.
					if (now.about?.subject !== about.subject) return now;
					return { ...now, about: result.kind === "done" ? { ...about, looked: result.value } : null };
				});
			});
		},
		[talk, overlap, language, conversation, edit],
	);
	const askAbout = useCallback<AskAbout>(
		({ subject, title, text = "" }) => {
			if (text !== "") {
				edit((now) => ({ ...now, text: [now.text.trimEnd(), text].filter(Boolean).join("\n\n") }));
			}
			if (subject !== null) look({ subject, title });
			onOpen();
		},
		[look, onOpen, edit],
	);
	const ai = useMemo<Ai>(
		() => ({
			...{ where, acts, backend, draft, look, edit, renew: () => setDraft(newDraft()) },
			...{ lookError: looking.error ?? "", looking: looking.pending },
		}),
		[where, acts, backend, draft, look, edit, looking.error, looking.pending],
	);
	return (
		<AskContext value={where === undefined ? undefined : askAbout}>
			<AiContext value={ai}>{children}</AiContext>
		</AskContext>
	);
}
const NO_ACTS: CardActs = {};

/** Says why there is nothing to show, or draws what is held. */
export function Held<H>({
	hold,
	children,
}: {
	readonly hold:
		| { readonly kind: "loading" }
		| Exclude<Hold<typeof AiTalk>, { kind: "ready" }>
		| { kind: "ready"; held: H };
	readonly children: (held: H) => ReactNode;
}) {
	const t = useAiWords();
	switch (hold.kind) {
		case "loading":
			return <p>{t("reading")}</p>;
		case "unavailable":
			return <p data-ai-refused="">{hold.why ?? t("onlyAdmin")}</p>;
		case "failed":
			return <p role="alert">{hold.error}</p>;
		case "ready":
			return children(hold.held);
	}
}
