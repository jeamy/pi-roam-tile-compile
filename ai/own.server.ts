// What the AI's server files share: what a table keeps of it, and the one object that talks to the backend's AI.

import { TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { arr, bool, method, nul, obj, str, union } from "../shell/objects.ts";
import {
	Answer,
	Applied,
	Asked,
	Brief,
	Found,
	Language,
	Looked,
	Question,
	Reach,
	Setup,
	Subject,
	Taken,
	Talk,
	Usage,
} from "./model.ts";

/**
 * `asked`: the question under way, written down before it is sent and taken out once it ended: found after a restart,
 * it isn't asked again. `known`: the names of the last ones. No text of a conversation is kept here.
 */
const Kept = obj({
	conversation: str(),
	asked: union([obj({ once: str(), at: str(), by: str(), conversation: str() }), nul()]),
	known: arr(str()),
});
export const NO_AI = { conversation: "", asked: null, known: [] };
export const AiValue = tileCompilePlugin.thingValue(TableKind, "ai", { version: 1, schema: Kept, empty: NO_AI });

/** `caller`: the name the caller's right is asked for again by (`access.ts`). */
const Caller = { caller: str() };

export const TableAi = tileCompilePlugin.local("ai-desk", {
	version: 1,
	params: { table: TableId },
	members: {
		brief: Brief,
		reach: Reach,
		setup: union([Setup, nul()]),
		usage: union([Usage, nul()]),
		talk: Talk,
		answer: union([Answer, nul()]),
		refresh: method(),
		/** Reads the settings, the usage and the open cards again. */
		poll: method(),
		look: method(obj({ subject: Subject, conversation: str(), language: Language }), Looked),
		/** `page`: as `caller`, for as long as the page of who asks is there. */
		ask: method(obj({ question: Question, by: str(), ...Caller, page: str() }), Asked),
		stop: method(),
		settle: method(),
		find: method(obj({ query: str(), from: str() }), Found),
		open: method(obj({ conversation: str() })),
		remove: method(obj({ conversation: str(), ...Caller })),
		/** `owner`: whether the caller is one, who alone says which program the backend runs. */
		take: method(obj({ card: str(), paths: arr(str()), owner: bool() }), Taken),
		apply: method(obj({ card: str(), once: str(), ...Caller }), Applied),
		dismiss: method(obj({ card: str() }), Applied),
	},
});
