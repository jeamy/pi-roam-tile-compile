// The two objects a page holds for the AI. Neither is a member of the table: whoever makes a session is an Admin there
// and could take a table along, but asking costs the owner's money. So each has an admission of its own (`access.ts`):
// the talk for an Admin of the Pi who may read the table, the settings with their keys for an owner alone.

import { TableId } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { arr, bool, method, nul, obj, Server, str, union, WorkspaceId } from "../shell/objects.ts";
import {
	Answer,
	Applied,
	Asked,
	Brief,
	Change,
	Changed,
	Exclusion,
	Found,
	Language,
	Learned,
	Looked,
	Models,
	Once,
	Probed,
	Question,
	Reach,
	Seen,
	Settings,
	Setup,
	Snapshot,
	Subject,
	Taken,
	Talk,
	Usage,
} from "./model.ts";

/** `pi`: the Pi's own workspace, which the server checks to be it. */
const At = { pi: WorkspaceId, workspace: WorkspaceId, table: TableId };
const CardId = str({ min: 1, max: 40 });
const Uid = str({ min: 1, max: 100 });

/** The AI's talk at a table, the same for everyone who holds it. Nothing here asks a model but `ask`. */
export const AiTalk = tileCompilePlugin.remote("ai-talk", {
	version: 1,
	params: At,
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		brief: Brief,
		reach: Reach,
		setup: union([Setup, nul()]),
		usage: union([Usage, nul()]),
		talk: Talk,
		answer: union([Answer, nul()]),
	},
	methods: {
		/** Reads the settings, the usage and the conversation again. */
		refresh: method(),
		/** What the backend makes of a subject, before anything is asked. It keeps it as a reference of a conversation. */
		look: method(obj({ subject: Subject, conversation: str({ max: 40 }), language: Language }), Looked),
		ask: method(Question, Asked),
		/** Has the answer under way stopped. */
		stop: method(),
		/** Takes back what the last answer said of itself. */
		settle: method(),
		find: method(obj({ query: str({ max: 200 }), from: str({ max: 20 }) }), Found),
		/** Shows another conversation to everyone at the table, `""` for a new one. */
		open: method(obj({ conversation: str({ max: 40 }) })),
		/** Deletes a conversation from the backend, for good. */
		remove: method(obj({ conversation: str({ min: 1, max: 40 }) })),
		/** Puts the chosen values of a card into the table's draft, and dismisses the card. */
		take: method(obj({ card: CardId, paths: arr(str({ max: 300 }), { min: 1, max: 500 }) }), Taken),
		/** Has the backend save a card's values as its config, as one confirmation named `once`. */
		apply: method(obj({ card: CardId, once: Once }), Applied),
		dismiss: method(obj({ card: CardId }), Applied),
		learned: method(undefined, arr(Learned)),
		snapshots: method(obj({ uid: Uid }), arr(Snapshot)),
		snapshot: method(obj({ uid: Uid, id: str({ min: 1, max: 200 }) }), str()),
		/** Lets an MCP client read a subject for a while. */
		share: method(obj({ ref: str({ min: 1, max: 60 }) }), obj({ id: str(), until: str() })),
		/** A data address of the archived picture of a run. */
		preview: method(obj({ uid: Uid }), str()),
		/** Tells the archive the folder a moved run is in now. */
		relink: method(obj({ uid: Uid, dir: str({ min: 1, max: 4096 }) })),
		/** Leaves a run out of what is learned from, `why` null taking it in again. */
		exclude: method(obj({ uid: Uid, why: union([Exclusion, nul()]) })),
	},
});

/** The AI's settings, for an owner of the Pi. A key goes in here and never comes out. */
export const AiSettings = tileCompilePlugin.remote("ai-settings", {
	version: 1,
	params: { table: TableId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		read: method(undefined, Settings),
		// Each of these names the settings it was pressed at, and does nothing at others.
		change: method(obj({ seen: Seen, change: Change }), Changed),
		/** Sets the key of a saved offer. Not bounded here: an error must not repeat it. */
		setKey: method(obj({ seen: Seen, offer: str({ max: 40 }), key: str() }), Changed),
		removeKey: method(obj({ seen: Seen, offer: str({ max: 40 }) }), Changed),
		models: method(obj({ seen: Seen, offer: str({ max: 40 }) }), Models),
		/** Asks a model for a word, which costs tokens. */
		probe: method(obj({ seen: Seen, offer: str({ max: 40 }), model: str({ max: 200 }), confirmed: bool() }), Probed),
	},
});
