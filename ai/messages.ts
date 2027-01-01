// The texts of the AI's tile, a catalog of their own.
import { tileCompilePlugin } from "../plugin.ts";

type Texts = Readonly<Record<string, string>>;

/** What a code of the backend, or of this plugin, means. One without words here is told as it is. */
const codes: Readonly<Record<"en" | "de", Texts>> = {
	en: {
		KI_AUS: "No AI available: its rights are set to Off in the backend.",
		READ_ONLY: "The backend's AI may only read.",
		KEY_FEHLT: "The provider needs a key, and none is stored.",
		KEY_UNGUELTIG: "Sign-in at the provider failed: the key is wrong, revoked or of another provider.",
		MODELL_UNBEKANNT: "Model not found at this address. Check both in the settings.",
		ANFRAGE_UNGUELTIG: "Error in the request, as the provider reports.",
		RATENLIMIT: "Too many requests in a short time for this provider. Try again later.",
		ANBIETER_UEBERLASTET: "No answer possible at the provider's end for now. Try again later.",
		NETZ: "The backend has no connection to the provider.",
		UMLEITUNG: "The saved address only points on to another one. Enter the final address in the settings.",
		ZIEL_UNSICHER: "The provider's address begins with http://. Off the backend's machine a key needs https://.",
		ZEITLIMIT: "The answer took longer than the settings allow for one question.",
		ANTWORT_UNLESBAR: "The provider sent something the backend can't interpret.",
		KEIN_ANGEBOT: "The chosen provider isn't in the settings any more.",
		BUDGET_ERREICHT: "What is left for this month doesn't cover the next request.",
		PREIS_FEHLT: "Enter the model's prices first: without them the backend can't check the budget.",
		GESPRAECH_BESCHAEFTIGT:
			"The conversation is being answered, perhaps in tile_compile's own page, or four others are.",
		GESPRAECH_UNBEKANNT: "Conversation not found in the backend; it may have been deleted.",
		BEZUG_UNBEKANNT: "The backend doesn't find what the question is about.",
		BEZUG_VERALTET: "The reference is out of date: its file was written to since.",
		INVALID_ARGUMENTS: "The backend refused the values.",
		PREVIEW_EXPIRED: "The card has expired.",
		PREVIEW_STATE_CHANGED: "The config or the run has changed since the card was made.",
		PREVIEW_PLAN_MISMATCH: "The card doesn't match its plan.",
		PREVIEW_APPLIED: "The card is already applied.",
		PREVIEW_DISMISSED: "The card is dismissed.",
		PREVIEW_APPLYING: "The card is being applied, or was interrupted at it.",
		NOT_FOUND: "The backend no longer has it.",
		RUN_NOT_FOUND: "The backend doesn't find the run.",
		RUN_ACTIVE: "The run is being computed, so its config stays as it is. Nothing was written.",
		INTERNAL: "Internal error of the backend.",
		MOVED: "The settings or the backend have changed since. Read them again.",
		RUN_NOT_LISTED: "The backend doesn't list the run any more.",
		EDITOR_CLOSED: "No picture is open in the live editor.",
		RUN_ID_AMBIGUOUS:
			"Two folders at the backend have a run with this id, and the AI knows a run by its id alone. Nothing was carried out.",
		RUN_AMBIGUOUS:
			"The backend names runs by their id alone, and this one isn't unique. The question can only have it as text.",
		TOO_LONG: "The question is empty or too long.",
		unreachable: "The backend can't be reached.",
		timeout: "The backend didn't answer in time.",
		tooLarge: "The backend's answer is too large.",
		badAnswer: "The backend's answer is not as expected.",
		refused: "The backend refused the request.",
		badDefault: "The backend's address is unusable.",
	},
	de: {
		KI_AUS: "Keine KI verfügbar: Ihre Rechte stehen im Backend auf „Aus“.",
		READ_ONLY: "Die KI des Backends darf nur lesen.",
		KEY_FEHLT: "Der Anbieter braucht einen Schlüssel, es ist keiner hinterlegt.",
		KEY_UNGUELTIG:
			"Anmeldung beim Anbieter gescheitert: Der Schlüssel ist falsch, gesperrt oder von einem anderen Anbieter.",
		MODELL_UNBEKANNT: "Modell unter dieser Adresse nicht gefunden. Beides in den Einstellungen prüfen.",
		ANFRAGE_UNGUELTIG: "Fehler in der Anfrage laut Anbieter.",
		RATENLIMIT: "Zu viele Anfragen in kurzer Zeit für diesen Anbieter. Später erneut versuchen.",
		ANBIETER_UEBERLASTET: "Beim Anbieter ist zurzeit keine Antwort möglich. Später erneut versuchen.",
		NETZ: "Das Backend hat keine Verbindung zum Anbieter.",
		UMLEITUNG: "Die gespeicherte Adresse verweist nur weiter. In den Einstellungen die endgültige Adresse eintragen.",
		ZIEL_UNSICHER:
			"Die Adresse des Anbieters beginnt mit http://. Außerhalb des Backend-Rechners braucht ein Schlüssel https://.",
		ZEITLIMIT: "Die Antwort dauerte länger, als die Einstellungen für eine Frage erlauben.",
		ANTWORT_UNLESBAR: "Der Anbieter hat etwas geschickt, das das Backend nicht auswerten kann.",
		KEIN_ANGEBOT: "Der gewählte Anbieter steht nicht mehr in den Einstellungen.",
		BUDGET_ERREICHT: "Der Rest für diesen Monat deckt die nächste Anfrage nicht.",
		PREIS_FEHLT: "Erst die Preise des Modells eintragen: Ohne sie kann das Backend das Budget nicht prüfen.",
		GESPRAECH_BESCHAEFTIGT:
			"Das Gespräch wird gerade beantwortet, vielleicht in der Oberfläche von tile_compile, oder es laufen vier andere.",
		GESPRAECH_UNBEKANNT: "Gespräch im Backend nicht gefunden, vielleicht wurde es gelöscht.",
		BEZUG_UNBEKANNT: "Das Backend findet nicht, worauf sich die Frage bezieht.",
		BEZUG_VERALTET: "Der Bezug ist überholt: Seine Datei wurde inzwischen neu geschrieben.",
		INVALID_ARGUMENTS: "Das Backend hat die Werte abgelehnt.",
		PREVIEW_EXPIRED: "Die Karte ist abgelaufen.",
		PREVIEW_STATE_CHANGED: "Config oder Lauf haben sich seit der Karte geändert.",
		PREVIEW_PLAN_MISMATCH: "Die Karte passt nicht zu ihrem Plan.",
		PREVIEW_APPLIED: "Die Karte ist schon angewendet.",
		PREVIEW_DISMISSED: "Die Karte ist verworfen.",
		PREVIEW_APPLYING: "Die Karte wird gerade angewendet oder wurde dabei unterbrochen.",
		NOT_FOUND: "Das Backend hat den Eintrag nicht mehr.",
		RUN_NOT_FOUND: "Das Backend findet den Lauf nicht.",
		RUN_ACTIVE: "Der Lauf rechnet, deshalb bleibt seine Config, wie sie ist. Es wurde nichts geschrieben.",
		INTERNAL: "Interner Fehler des Backends.",
		MOVED: "Einstellungen oder Backend haben sich geändert. Neu lesen.",
		RUN_NOT_LISTED: "Das Backend führt den Lauf nicht mehr auf.",
		EDITOR_CLOSED: "Im Live-Editor ist kein Bild offen.",
		RUN_ID_AMBIGUOUS:
			"Beim Backend haben mehrere Ordner einen Lauf mit dieser Kennung, und die KI kennt einen Lauf nur daran. Es wurde nichts ausgeführt.",
		RUN_AMBIGUOUS:
			"Das Backend nennt Läufe nur mit ihrer Kennung, und diese ist nicht eindeutig. Der Lauf kann nur als Text in die Frage.",
		TOO_LONG: "Die Frage ist leer oder zu lang.",
		unreachable: "Backend nicht erreichbar.",
		timeout: "Das Backend hat nicht rechtzeitig geantwortet.",
		tooLarge: "Die Antwort des Backends ist zu groß.",
		badAnswer: "Die Antwort des Backends ist nicht wie erwartet.",
		refused: "Das Backend hat die Anfrage abgelehnt.",
		badDefault: "Die Adresse des Backends ist unbrauchbar.",
	},
};
/** With these the backend's own words, German always, say more than the code. */
const WORDY = ["INVALID_ARGUMENTS", "ANFRAGE_UNGUELTIG", "INTERNAL", "NETZ", "PREVIEW_STATE_CHANGED"];
const failed =
	(language: "en" | "de") =>
	(code: string, words: string): string => {
		const known = codes[language][code];
		if (known === undefined) return [code, words].filter(Boolean).join(": ");
		return WORDY.includes(code) && words !== "" ? `${known} ${words}` : known;
	};

const by =
	(texts: Texts) =>
	(key: string): string =>
		texts[key] ?? key;

/** What a form of the backend stands for (`ai/subjects.ts`). */
const subject =
	(names: Texts) =>
	(form: string): string => {
		const [kind = "", ...rest] = form.split(":");
		const name = names[kind];
		if (name === undefined) return form;
		if (kind === "phase") return `${name} ${rest.at(-1)} (${rest.slice(0, -1).join(":")})`;
		if (kind === "log") return `${name} (${rest.slice(0, -1).join(":")})`;
		if (kind === "artefakt") return `${name} ${rest.slice(1).join(":")} (${rest[0]})`;
		return kind === "live" ? name : `${name} ${rest.join(":")}`;
	};

const money = (language: string) => (dollars: number) => {
	const digits = dollars !== 0 && dollars < 0.1 ? 4 : 2;
	return `${dollars.toLocaleString(language, { minimumFractionDigits: digits, maximumFractionDigits: digits })} USD`;
};

export const aiMessages = tileCompilePlugin.messages(
	{
		en: {
			language: "en",
			reading: "Reading …",
			onlyAdmin: "Only for an Admin of this Pi: questions cost money and show data of the runs.",
			onlyOwner: "Only an owner of this Pi sees and changes the settings of the AI.",
			noBackend: "The table has no usable address of a backend.",
			goesOn: "An answer is under way. Stop it or wait for its end.",
			noTalk: "No conversation has this id.",
			failed: failed("en"),
			away: "The AI of the backend can't be read. Shown is the last known state.",
			closed:
				"The backend offers its AI on its own machine only: it has to listen on 127.0.0.1, and the table's address has to be http://127.0.0.1 or http://localhost with its port.",

			views: "Views of the AI",
			part: by({ talk: "Conversation", talks: "Conversations", learning: "Learning history", settings: "Settings" }),
			openTalk: "Open the AI",
			askAbout: "Ask the AI",
			cardsWait: (n: number) => (n === 1 ? "1 proposal is open." : `${n} proposals are open.`),

			money: money("en"),
			budget: "Monthly budget",
			spent: (spent: string, budget: string, month: string) => `${spent} of ${budget} spent (${month})`,
			spentShort: (spent: string, budget: string) => `${spent} of ${budget}`,
			spentNoBudget: (spent: string, month: string) => `${spent} spent (${month}), no budget set`,
			reserved: (reserved: string) => `${reserved} set aside for answers under way`,
			unpriced: "Some requests had no price: the sum is too low.",
			byModel: "By model",
			tokens: (input: string, output: string, rounds: number) =>
				`${input} tokens in, ${output} out, ${rounds === 1 ? "1 request" : `${rounds} requests`}`,
			cost: (cost: string, estimated: boolean) => (estimated ? `about ${cost} (estimated)` : cost),
			costUnknown: "cost open, a price is missing",
			costs: "Costs",

			askedWith: "Model",
			offer: "Provider",
			model: "Model",
			noModel: "no model",
			effortLabel: "Effort",
			effort: (effort: string) => (effort === "" ? "not specified" : effort),
			price: (input: number, output: number) => `${input} USD in, ${output} USD out for 1M tokens`,
			priceNone: "no price",
			priceTier: (from: string, input: number, output: number) =>
				`a request that takes in ${from} tokens or more: ${input} USD in, ${output} USD out, for all of it`,
			priceHint: by({
				changed: "Pi's list has a new price for this model. An owner takes it over in the settings.",
				open: "Pi's list has another price for this model. An owner takes it over in the settings.",
				dearer: "Large requests cost more than shown here: Pi's list has a price tier the backend doesn't have.",
			}),
			choiceGlobal:
				"The backend has one choice for all: a change here also counts for tile_compile's own page and every other table.",
			choiceOwner: "Only an owner of this Pi changes the choice. It counts for the whole backend.",
			keyState: (state: string, variable = "") =>
				state === "missing"
					? "none stored"
					: state === "environment"
						? `from the backend's environment${variable === "" ? "" : ` (${variable})`}`
						: "stored in the backend",
			mode: by({ off: "Off", read: "Read", write: "Propose" }),
			modeMeans: by({
				off: "no question is answered.",
				read: "the AI reads config, runs, logs and pictures.",
				write: "the AI also proposes changes. Each waits for a person's confirmation.",
			}),
			editWrites:
				"If you ask for it, the AI applies steps to the picture itself. Each is marked as the AI's and can be taken back alone. It exports and deletes nothing, and leaves the steps of people.",
			editReads: "The AI only looks at the picture. To apply steps it needs the mode that may also propose changes.",
			sharedHint:
				"Everyone who may use the AI at this table sees the same conversation. Conversations are stored in the backend and also show in tile_compile's own page.",

			newTalk: "New conversation",
			startNew: "New conversation",
			refresh: "Read again",
			untitled: "Untitled",
			talkReading: "Reading the conversation …",
			talkEmpty: "No question yet.",
			talkGone: "Deleted in the backend meanwhile.",
			talkFailed: "The conversation could not be read.",
			talkCut: "Older messages are not shown. The AI gets them all the same.",
			speaker: by({ person: "Question", model: "AI", program: "tile_compile, without a model" }),
			you: "You",
			other: "Another person at the table",
			notes: (n: number) => (n === 1 ? "1 note added by tile_compile" : `${n} notes added by tile_compile`),
			broken: "The answer broke off.",
			toolCalled: "called",
			toolDone: "done",
			toolFailed: (code: string) => `failed: ${code}`,
			toolInput: "Input",
			toolResult: "Result, beginning",
			waiting: "Waiting for the answer …",
			answering: "Answering …",
			stopping: "Stopping …",
			end: by({
				cut: "Incomplete: the model used up the output tokens allowed per request.",
				refused: "No answer to this: the model won't deal with the question.",
				stopped: "Stopped. What was asked until then is charged.",
				rounds: "Ended early: the answer needed more requests than the settings allow.",
				failed: "The answer ended with an error.",
				lost: "The connection to the backend broke off, which ends the answer there. What was asked until then is charged. The question is not sent again.",
				restarted:
					"Pi was restarted during the last answer, which ended it. What was asked until then is charged. The question is not sent again.",
				unsent: "The question was not sent after all.",
				elsewhere:
					"The backend was changed, which ended the answer. What came of it is in the conversation at the former backend. It may have cost something. The question is not sent again.",
			}),
			entryBroken: "This entry can't be shown. The others aren't affected.",
			putBack: "Put the question back into the field",

			question: "Question",
			previewShow: "Show the picture",
			previewOf: (run: string) => `Archived picture of ${run}`,
			relink: "Link anew",
			relinkHint: "After a run's folder was moved: name where it is now, and the archive goes on with it.",
			relinkDir: "Folder of the run",
			relinkText: (dir: string) => `The archive then takes this run to be in ${dir}.`,
			relinkTitle: (run: string) => `Link ${run} anew?`,
			relinked: "Linked.",
			askScan: "Ask about the scan",
			scanQuestion: "Is anything about these values of my lights unusual?",
			askEntry: "Ask about this run",
			share: "Let an MCP client read it",
			shared: (until: string) => `An MCP client may read this until ${until}. Its id:`,
			mcp: "Connect a client of your own (MCP)",
			mcpHint: "An MCP client on the backend's machine, such as Claude Code, has the same tools as this chat.",
			mcpEverywhere: "Enter it for all folders (--scope user)",
			mcpCopy: "Copy the command",
			mcpCopied: "Copied",
			mcpToken: "This backend asks for a token. It is in the file .tile_compile_mcp_token beside the start script.",
			mcpOff: "With the AI off, MCP can't be reached.",
			mcpOpen:
				"Writing is allowed and no token is asked: every program on that machine may propose changes over MCP and carry them out after its own confirmation. TILE_COMPILE_MCP_TOKEN makes MCP ask for one.",
			chat: "AI chat",
			chatClose: "Close",
			placeholder: "Question about the config, a run or a result",
			send: "Send",
			sendFree: "Send (without a model, free)",
			sendHow: "Only this button sends.",
			stop: "Stop",
			tooLong: (bytes: number, most: number) => `Too long: ${bytes} of at most ${most} bytes.`,
			beforeFree:
				"Goes to no model, as the key or the model is missing, and costs nothing. tile_compile answers from its own data.",
			beforeWith: (model: string, effort: string, backend: string) =>
				`Goes to ${model}${effort === "" ? "" : `, effort ${effort}`}, over the backend ${backend}.`,
			beforeShort: (model: string, round: string, left: string) =>
				[model, round && `at least ${round} a request`, left && `${left} left`].filter(Boolean).join(", "),
			elsewhere: (before: string, now: string) =>
				`The question was begun for the backend ${before}. The table now asks ${now}, with other runs and costs of its own.`,
			askHere: "Ask this backend",
			beforeRound: (round: string, rounds: number) =>
				`Before each request the backend sets aside at least ${round}, for at most ${rounds} requests per question.`,
			beforeLeft: (left: string) => `Left of the budget: ${left}.`,
			beforeNearly: (rounds: number) =>
				`Budget nearly used up: enough for at most ${rounds === 1 ? "1 request" : `${rounds} requests`}. An answer that needs more ends with an error and is charged up to there.`,
			shut: by({
				off: "The rights of the AI are set to Off. An owner changes that in the settings.",
				reached:
					"The month's budget doesn't cover another request. Nothing is sent. An owner changes the budget, the output limit or the model.",
				noPrice: "The model has no price. With a monthly budget the backend asks only models with a price.",
			}),
			asked: (kind: string, code: string): string =>
				({
					busy: "Another question of this table is under way. This one was not sent.",
					moved:
						code === "CONVERSATION"
							? "Another conversation was opened at the table meanwhile. The question was not sent."
							: code === "BACKEND"
								? "The table asks another backend now. The question was not sent."
								: "Model or key have changed since. The question was not sent. Check the model and the price.",
					draft: "The draft has changed since. The question was not sent. Read the reference again.",
					budget: "The month's budget doesn't cover the question. It was not sent.",
					noPrice: "The model has no price. The question was not sent.",
					off: "The rights of the AI are set to Off. The question was not sent.",
					notSent: "The question was not sent.",
					refused: "The question was refused and not put to a model.",
				})[kind] ?? kind,

			subject: subject({
				config: "Parameter",
				lauf: "Run",
				phase: "Phase",
				log: "Log entry",
				artefakt: "File",
				scan: "Scan value",
				live: "Picture in the live editor",
			}),
			subjectReading: "Reading what goes along …",
			subjectRemove: "Remove",
			subjectAgain: "Read the reference again",
			along: (form: string) => `Goes along: ${form}`,
			alongHint:
				"As the backend has it now. It reads it again when the question is sent. A picture is not sent along.",
			draftAlong: "Goes along as a draft that isn't saved",
			draftMoved: "The draft has changed since the reference was read.",
			lookRefused: "Not available as a reference.",

			parameter: "Parameter",
			saved: "Saved",
			draft: "Draft",
			proposed: "Proposed",
			cardState: by({
				reading: "state is being read",
				waiting: "open",
				running: "being applied",
				applied: "applied",
				dismissed: "dismissed",
				expired: "expired",
				gone: "no longer in the backend",
				unread: "state not readable",
				sent: "carried out here, still open in the backend",
			}),
			cardUntil: (time: string) => `open until ${time}`,
			cardEffect: by({
				tc_config_vorschlag: "proposes config values.",
				tc_lauf_starten: "would start a run.",
				tc_lauf_fortsetzen: "would resume a run and overwrite its results from that phase on.",
				tc_lauf_stoppen: "would stop a run.",
				tc_live_editor: "would export the edited picture into the run's folder.",
			}),
			cardTarget: (name: string) => `Target: ${name}`,
			cannotTake: "Not allowed by the schema, or unknown.",
			programOwner: "Names a program the backend runs: only an owner of this Pi takes it over.",
			tooLongValue: (most: number) => `Too long to show (over ${most} characters).`,
			locked: by({
				long: "The card holds a value too long to be checked here. None of its values can be taken or saved here.",
				odd: "The card holds entries that can't be shown clearly. None of its values can be taken or saved here.",
			}),
			take: (n: number) => (n === 1 ? "Take 1 value into the draft" : `Take ${n} values into the draft`),
			takeHint:
				"Values taken become changes of the table's draft and are saved like any other. The card is then dismissed in the backend, so that it can't be applied a second time.",
			applyCard: "Save directly …",
			applyDrafted: "Saving directly needs a draft without changes. Values can be taken into the draft.",
			applyNotAll:
				"Saving directly takes only values the schema allows, and no program the backend runs. Values can be taken into the draft.",
			applyAsk: (n: number) =>
				`Save ${n === 1 ? "this value" : `these ${n} values`} as the backend's config? The next run started takes them, also from tile_compile's own page.`,
			applyNow: "Save now",
			cardNo: (why: string, what: string): string =>
				({
					export: "This card of the live editor can't be carried out from here.",
					yaml: "The card brings a whole config of its own, which a start or a resume from here would leave out. Its values can be entered in the parameters.",
					revision:
						"The card is about an earlier version of the config, which a resume from here would leave out. The values can be entered in the parameters.",
					more: `The card says something the plugin doesn't know: ${what}`,
					unreadable: `A part of the card is missing, too long or not readable: ${what}`,
					phase: `No run can be resumed from this phase: ${what || "–"}`,
					folders: `The card names ${what} folders. A new run from here takes one.`,
					pattern: `The card takes some of the files alone (${what}). A new run from here takes all of a folder.`,
					noRun: `The backend doesn't list this run: ${what}`,
					twoRuns: `More than one run has the id ${what}. The card doesn't say which one it means.`,
					mode: `The card is about the colour mode ${what}, the saved config has another one. It is changed and saved in the parameters.`,
					filters: `The lights have filters (${what}), and each would be a run of its own. The card is about one run over the folder.`,
				})[why] ?? "Can't be carried out in the plugin yet.",
			cardOpens: "Opens the table's own check. Nothing is sent before it is confirmed there.",
			cardShows: (run: string) => `The table then shows ${run}, for everyone at it.`,
			toResume: (phase: string) => `Check: ${phase} and what follows`,
			toExport: "To the export",
			toStart: "Check the new run",
			lightsOf: (of: string): string => ({ folder: "Folder", name: "Run name" })[of] ?? "Lights",
			atTable: "Table",
			lightsFirst:
				"The lights of the table are others. Taking the card's over changes them for everyone at the table.",
			lightsTake: "Take into the lights",
			carriedFrom: (title: string) => `Filled in from the AI's card "${title}".`,
			carriedEnds: "The card is dismissed as soon as this was sent.",
			differs: "This isn't what the card proposes. It can be sent; the card stays open then.",
			differsBy: (of: string, card: string, sent: string): string => {
				if (of === "config") return `Config: with open changes (${sent}); the card has none`;
				if (of === "filter") return `Filter: ${sent}; the card takes the whole folder`;
				const name = { phase: "Phase", folder: "Folder", name: "Run name", mode: "Colour mode" }[of] ?? of;
				return `${name}: ${sent || "–"}; the card has ${card || "–"}`;
			},
			carriedDrop: "Go on without the card",
			carriedOther: (run: string) => `The card is about another run than the one the table shows now: ${run}`,
			resumeSent: (run: string, phase: string) => `run ${run} resumed from ${phase}`,
			startSent: (run: string, folders: string, changes: string) =>
				`run ${run} started over ${folders}, with ${changes === "" ? "the saved config" : `open changes to the saved config (${changes})`}`,
			stopSent: (run: string) => `stop of run ${run} requested`,
			stopWent: "Stop requested.",
			sentOther: (title: string, what: string, by: string, unclear: boolean) =>
				`Note on the card "${title}": the table sent something else than it proposes: ${what}${unclear ? " (no answer came, so whether it took effect is open)" : ""}. ${by}. The card is still open.`,
			sentNote: (title: string, what: string, unclear: boolean) =>
				`Note on the card "${title}": carried out by the table itself and dismissed for that reason: ${what}${unclear ? ". No answer came, so whether it took effect is open" : ""}`,
			dismiss: "Dismiss",
			cancel: "Cancel",
			takenNote: (title: string, list: string) =>
				`Note on the card "${title}": taken into the table's draft, not saved yet: ${list}`,
			takenAs: by({
				taken: "Taken into the draft.",
				open: "Taken into the draft. The card is still open in the backend: don't apply it there as well.",
				none: "No value was chosen.",
				failed: "Nothing was taken.",
				locked: "Nothing was taken: the card can't be checked here.",
				moved: "Nothing was taken: the table asks another backend now.",
			}),
			appliedAs: by({
				applied: "Saved as the backend's config.",
				dismissed: "Dismissed.",
				refused: "Not carried out.",
				draftOpen: "Not carried out: the draft has changes.",
				locked: "Not carried out: the card can't be checked here.",
				program: "Not carried out: the card names a program the backend runs. That goes through the draft alone.",
				notAllowed: "Not carried out: the card holds something the schema doesn't have or allow.",
				moved: "Not carried out: the table asks another backend now.",
				notHere: "Can't be carried out in the plugin yet.",
				unclear:
					"No answer of the backend. Whether the card was applied is unknown, and it isn't sent again. The config is read again.",
			}),
			cardNow: (state: string): string =>
				({
					applied: "Not possible: the card is already applied.",
					dismissed: "Not possible: the card is dismissed.",
					expired: "Not possible: the card has expired.",
					running: "Not possible: the card is being applied.",
					sent: "Not possible: the card was carried out from here already.",
					other: "Not possible: the card asks for something else than this.",
				})[state] ??
				codes.en[state] ??
				"Not possible: the backend no longer has the card.",

			talksSearch: "Search titles and texts",
			talksHint:
				"The backend's conversations, also those of tile_compile's own page. One opened shows for everyone at the table.",
			talksNone: "The list is empty.",
			more: "More",
			remove: "Delete",
			removeTalk: (title: string) => `Delete "${title}"`,
			removeNow: "Delete for good",

			learnedHint:
				"What the backend keeps of each run to learn from. It is read; only leaving a run out changes something.",
			learnedNone: "No run in the archive.",
			learnedStatus: (status: string) => status || "status unknown",
			issues: (n: number) => (n === 1 ? "1 issue" : `${n} issues`),
			filesState: by({
				available: "Run folder there",
				deletion_pending: "Run folder being deleted",
				deleted: "Run folder deleted",
				delete_failed: "Run folder not deleted completely",
				missing: "Run folder not found",
			}),
			snapshots: "Snapshots",
			excludeRun: "Leave out of learning",
			includeRun: "Take into learning again",
			excludeAsk: "Leave this run out of what the backend learns from?",
			includeAsk: "Take this run into what the backend learns from again?",
			excludeWhy: "Reason",
			exclusion: by({
				test_run: "Test run",
				invalid_data: "Data not usable",
				unreliable_measurements: "Measurements in doubt",
				user_choice: "Own choice",
			}),
			excludedFor: (why: string) =>
				`left out: ${{ test_run: "test run", invalid_data: "data not usable", unreliable_measurements: "measurements in doubt", user_choice: "own choice" }[why] ?? why}`,

			settingsHint: (backend: string) =>
				`Settings of the whole backend at ${backend}: they also count for tile_compile's own page.`,
			changed: by({
				saved: "Saved.",
				moved: "Not saved: the settings or the backend have changed since. Shown is the current state.",
				notLocal:
					"Not sent: a key goes only to a backend on the machine Pi runs on. For another one, set it there.",
				refused: "Not saved.",
				unclear: "No answer of the backend. Shown is what it has now.",
			}),
			modeTitle: "Rights of the AI",
			modeCapped: (mode: string) => `A variable set where the backend runs allows at most: ${mode}`,
			budgetLabel: "Budget per month in USD",
			budgetHint: "Empty: no budget. When it is reached, the backend sends no more questions to a model.",
			save: "Save",
			limits: "Limits per question",
			limit: by({
				rounds: "Requests per question",
				outputTokens: "Longest output of a request (tokens)",
				seconds: "Longest duration (seconds)",
			}),
			range: (low: number, high: number) => `${low} to ${high}`,
			limitsHint: "The backend sets the price of the whole output limit aside before each request.",
			prices: "Prices",
			pricesHint: "Amounts in USD for 1,000,000 tokens. An empty cache field takes the amount of the input.",
			pricesWaiting: (n: number) =>
				`${n === 1 ? "One model has" : `${n} models have`} Pi's price filled in, not saved yet. Save takes over all of them.`,
			noTiers:
				"This backend left out the price tiers it was sent: large requests cost more than it reckons. A newer tile_compile takes them, once the prices are saved again.",
			priceStand: by({
				same: "Pi's price",
				filled: "Pi's price, not saved yet",
				tiers: "Pi's price; the backend lacks the tiers",
				own: "own price",
			}),
			priceChanged: "Pi's list has changed since the last save.",
			priceInPi: (input: number, output: number) => `In Pi: ${input} in, ${output} out`,
			priceWas: (was: number) => `saved: ${was}`,
			priceWasEmpty: "saved: empty",
			takePrice: "Take Pi's price",
			keepPrice: "Keep the saved price",
			tierFrom: (from: string) => `Requests with an input of at least ${from} tokens`,
			priceOf: by({ input: "Input", output: "Output", cacheWrite: "Into the cache", cacheRead: "From the cache" }),
			offers: "Providers",
			addOffer: (name: string) => `Add ${name}`,
			openaiName: "OpenAI compatible",
			offerName: "Name",
			offerAddress: "Address",
			addressHint: (api: string): string =>
				api === "anthropic"
					? "The host alone (https://api.anthropic.com): the backend adds the path."
					: "Host and version. OpenAI: https://api.openai.com/v1, Ollama on the backend's machine: http://127.0.0.1:11434/v1",
			models: "Models",
			modelsHint: "One per line.",
			loadModels: "Get the provider's list (free)",
			addModel: "Take over one of the provider's models",
			offerFlag: by({
				needsKey: "usable only with a key",
				images: "takes pictures as input",
				eagerInput: "stream tool calls (eager_input_streaming; untick it for a proxy that doesn't know the field)",
			}),
			effortField: "Request field that carries the effort",
			effortFieldHint: "Often reasoning_effort. Without a name the effort stays out of the request.",
			removeOffer: "Remove",
			saveFirst: "The key's field appears after saving the provider.",
			key: "Key",
			keyHint: (backend: string, address: string) =>
				`Goes to the backend ${backend} and is never shown again. The backend sends it to ${address} alone.`,
			keyAddress: "Save the address first: the key is bound to it.",
			keyFar:
				"Locked: the backend isn't on the machine Pi runs on, and a key isn't sent over the network. Set it there.",
			setKey: "Set the key",
			removeKey: "Remove the key",
			probe: "Test the model …",
			probeAsk:
				"The test puts a short question to the model. It costs a few tokens, also when the budget is reached.",
			probeNow: "Test now (costs tokens)",
			probeOk: (ms: number) => `The model answered after ${ms} ms.`,

			wireSubject: "Reference",
			wireSubjectWhy:
				"What a question is about goes along with it: only by a press on Ask the AI, and shown before it is sent.",
			wireNone: "Nothing asked about in this conversation yet.",
			wireProposal: "Proposal",
			wireNoProposal: "No proposal yet.",
			wireProposalWhy: "Proposed values reach the draft by a press on the card alone.",

			textDraft: (list: string) => `Open changes of the table, a draft that isn't saved:\n${list}`,
			textCheck: (title: string, run: string) => `Check of run ${run}: ${title}`,
			textFrame: (frame: number, run: string) => `Frame ${frame} of run ${run}:`,
			textComparison: (list: string) => `Comparison of the runs ${list}:`,
			textConfigs: "Differences of their configs:",
			textMore: (n: number) => `and ${n} more`,
			askDraft: "Ask the AI about the open changes",
		},
		de: {
			language: "de",
			reading: "Wird gelesen …",
			onlyAdmin: "Nur für Admins dieses Pi: Fragen kosten Geld und zeigen Daten der Läufe.",
			onlyOwner: "Die Einstellungen der KI sieht und ändert nur ein Besitzer dieses Pi.",
			noBackend: "Der Tisch hat keine brauchbare Adresse eines Backends.",
			goesOn: "Eine Antwort läuft. Erst abbrechen oder das Ende abwarten.",
			noTalk: "Kein Gespräch hat diese Kennung.",
			failed: failed("de"),
			away: "Die KI des Backends ist nicht lesbar. Gezeigt wird der letzte bekannte Stand.",
			closed:
				"Das Backend bietet seine KI nur auf dem eigenen Rechner an: Es muss auf 127.0.0.1 lauschen, und die Adresse am Tisch muss http://127.0.0.1 oder http://localhost mit seinem Port sein.",

			views: "Ansichten der KI",
			part: by({ talk: "Gespräch", talks: "Gespräche", learning: "Lernhistorie", settings: "Einstellungen" }),
			openTalk: "KI öffnen",
			askAbout: "KI dazu fragen",
			cardsWait: (n: number) => (n === 1 ? "1 Vorschlag ist offen." : `${n} Vorschläge sind offen.`),

			money: money("de"),
			budget: "Monatsbudget",
			spent: (spent: string, budget: string, month: string) => `${spent} von ${budget} verbraucht (${month})`,
			spentShort: (spent: string, budget: string) => `${spent} von ${budget}`,
			spentNoBudget: (spent: string, month: string) => `${spent} verbraucht (${month}), kein Budget gesetzt`,
			reserved: (reserved: string) => `${reserved} für laufende Antworten reserviert`,
			unpriced: "Einige Anfragen hatten keinen Preis: Die Summe ist zu niedrig.",
			byModel: "Nach Modell",
			tokens: (input: string, output: string, rounds: number) =>
				`${input} Tokens Eingabe, ${output} Ausgabe, ${rounds === 1 ? "1 Anfrage" : `${rounds} Anfragen`}`,
			cost: (cost: string, estimated: boolean) => (estimated ? `etwa ${cost} (geschätzt)` : cost),
			costUnknown: "Kosten offen, ein Preis fehlt",
			costs: "Kosten",

			askedWith: "Modell",
			offer: "Anbieter",
			model: "Modell",
			noModel: "kein Modell",
			effortLabel: "Effort",
			effort: (effort: string) => (effort === "" ? "nicht vorgegeben" : effort),
			price: (input: number, output: number) =>
				`Eingabe ${input.toLocaleString("de")} USD, Ausgabe ${output.toLocaleString("de")} USD für 1 Mio. Tokens`,
			priceNone: "kein Preis",
			priceTier: (from: string, input: number, output: number) =>
				`Anfragen ab ${from} Tokens Eingabe: ${input} USD Eingabe, ${output} USD Ausgabe, für die ganze Anfrage`,
			priceHint: by({
				changed:
					"Pis Liste hat für dieses Modell einen neuen Preis. Ein Besitzer übernimmt ihn in den Einstellungen.",
				open: "Pis Liste hat für dieses Modell einen anderen Preis. Ein Besitzer übernimmt ihn in den Einstellungen.",
				dearer:
					"Große Anfragen kosten mehr als hier angezeigt: Pis Liste hat eine Preisstufe, die im Backend fehlt.",
			}),
			choiceGlobal:
				"Das Backend kennt nur eine Wahl für alle: Eine Änderung gilt auch für die Oberfläche von tile_compile und jeden anderen Tisch.",
			choiceOwner: "Die Wahl ändert nur ein Besitzer dieses Pi. Sie gilt für das ganze Backend.",
			keyState: (state: string, variable = "") =>
				state === "missing"
					? "nicht hinterlegt"
					: state === "environment"
						? `aus der Umgebung des Backends${variable === "" ? "" : ` (${variable})`}`
						: "im Backend gespeichert",
			mode: by({ off: "Aus", read: "Lesen", write: "Vorschlagen" }),
			modeMeans: by({
				off: "Keine Frage wird beantwortet.",
				read: "Die KI liest Config, Läufe, Protokolle und Bilder.",
				write: "Die KI schlägt auch Änderungen vor. Jede wartet auf die Bestätigung einer Person.",
			}),
			editWrites:
				"Wenn du es verlangst, wendet die KI selbst Schritte am Bild an. Jeder ist als KI-Schritt markiert und einzeln rücknehmbar. Sie exportiert und löscht nichts und lässt die Schritte von Personen stehen.",
			editReads:
				"Die KI sieht das Bild nur an. Um Schritte anzuwenden, braucht sie den Modus, in dem sie auch Änderungen vorschlagen darf.",
			sharedHint:
				"Alle, die die KI an diesem Tisch nutzen dürfen, sehen dasselbe Gespräch. Gespräche liegen im Backend und stehen auch in der Oberfläche von tile_compile.",

			newTalk: "Neues Gespräch",
			startNew: "Neues Gespräch",
			refresh: "Neu lesen",
			untitled: "Ohne Titel",
			talkReading: "Gespräch wird gelesen …",
			talkEmpty: "Noch keine Frage gestellt.",
			talkGone: "Inzwischen im Backend gelöscht.",
			talkFailed: "Das Gespräch ließ sich nicht lesen.",
			talkCut: "Ältere Nachrichten werden nicht gezeigt. Die KI bekommt sie trotzdem.",
			speaker: by({ person: "Frage", model: "KI", program: "tile_compile, ohne Modell" }),
			you: "Du",
			other: "Andere Person am Tisch",
			notes: (n: number) => (n === 1 ? "1 Notiz von tile_compile" : `${n} Notizen von tile_compile`),
			broken: "Die Antwort brach ab.",
			toolCalled: "aufgerufen",
			toolDone: "fertig",
			toolFailed: (code: string) => `fehlgeschlagen: ${code}`,
			toolInput: "Eingabe",
			toolResult: "Ergebnis, Anfang",
			waiting: "Warten auf die Antwort …",
			answering: "Antwort läuft …",
			stopping: "Wird abgebrochen …",
			end: by({
				cut: "Unvollständig: Das Modell hat die je Anfrage erlaubten Ausgabe-Tokens verbraucht.",
				refused: "Keine Antwort: Das Modell befasst sich nicht mit dieser Frage.",
				stopped: "Abgebrochen. Was bis dahin angefragt war, kostet.",
				rounds: "Vorzeitig beendet: Die Antwort brauchte mehr Anfragen, als die Einstellungen erlauben.",
				failed: "Die Antwort endete mit einem Fehler.",
				lost: "Verbindung zum Backend abgerissen, damit endet dort die Antwort. Was bis dahin angefragt war, kostet. Die Frage wird nicht erneut gesendet.",
				restarted:
					"Pi wurde während der letzten Antwort neu gestartet, damit endete sie. Was bis dahin angefragt war, kostet. Die Frage wird nicht erneut gesendet.",
				unsent: "Die Frage wurde doch nicht gesendet.",
				elsewhere:
					"Das Backend wurde gewechselt, damit endete die Antwort. Was davon kam, steht im Gespräch am bisherigen Backend. Kosten können entstanden sein. Die Frage wird nicht erneut gesendet.",
			}),
			entryBroken: "Dieser Eintrag lässt sich nicht anzeigen. Die anderen sind nicht betroffen.",
			putBack: "Frage wieder ins Feld setzen",

			question: "Frage",
			previewShow: "Bild zeigen",
			previewOf: (run: string) => `Archiviertes Bild von ${run}`,
			relink: "Neu verknüpfen",
			relinkHint:
				"Nachdem ein Laufordner verschoben wurde: angeben, wo er jetzt liegt, dann führt das Archiv ihn weiter.",
			relinkDir: "Ordner des Laufs",
			relinkText: (dir: string) => `Das Archiv nimmt dann an, dass dieser Lauf in ${dir} liegt.`,
			relinkTitle: (run: string) => `${run} neu verknüpfen?`,
			relinked: "Verknüpft.",
			askScan: "Zum Scan fragen",
			scanQuestion: "Ist an diesen Werten meiner Lights etwas auffällig?",
			askEntry: "Zu diesem Lauf fragen",
			share: "Für MCP-Client freigeben",
			shared: (until: string) => `Ein MCP-Client darf das bis ${until} lesen. Kennung:`,
			mcp: "Einen eigenen Client verbinden (MCP)",
			mcpHint:
				"Ein MCP-Client auf dem Rechner des Backends, etwa Claude Code, hat dieselben Werkzeuge wie dieser Chat.",
			mcpEverywhere: "Für alle Ordner eintragen (--scope user)",
			mcpCopy: "Befehl kopieren",
			mcpCopied: "Kopiert",
			mcpToken:
				"Dieses Backend verlangt ein Token. Es steht in der Datei .tile_compile_mcp_token neben dem Start-Skript.",
			mcpOff: "Bei ausgeschalteter KI ist MCP nicht erreichbar.",
			mcpOpen:
				"Schreiben ist erlaubt und kein Token verlangt: Jedes Programm auf diesem Rechner kann über MCP Änderungen vorschlagen und nach eigener Bestätigung ausführen. Mit TILE_COMPILE_MCP_TOKEN verlangt MCP eines.",
			chat: "KI-Chat",
			chatClose: "Schließen",
			placeholder: "Frage zu Config, Lauf oder Ergebnis",
			send: "Senden",
			sendFree: "Senden (ohne Modell, kostenlos)",
			sendHow: "Nur dieser Knopf sendet.",
			stop: "Abbrechen",
			tooLong: (bytes: number, most: number) => `Zu lang: ${bytes} von höchstens ${most} Bytes.`,
			beforeFree:
				"Geht an kein Modell, weil Schlüssel oder Modell fehlt, und kostet nichts. tile_compile antwortet aus eigenen Daten.",
			beforeWith: (model: string, effort: string, backend: string) =>
				`Geht an ${model}${effort === "" ? "" : `, Effort ${effort}`}, über das Backend ${backend}.`,
			beforeShort: (model: string, round: string, left: string) =>
				[model, round && `je Anfrage ab ${round}`, left && `frei ${left}`].filter(Boolean).join(", "),
			elsewhere: (before: string, now: string) =>
				`Die Frage wurde für das Backend ${before} begonnen. Der Tisch fragt jetzt ${now}, mit eigenen Läufen und Kosten.`,
			askHere: "Dieses Backend fragen",
			beforeRound: (round: string, rounds: number) =>
				`Vor jeder Anfrage reserviert das Backend mindestens ${round}, bei höchstens ${rounds} Anfragen je Frage.`,
			beforeLeft: (left: string) => `Frei im Budget: ${left}.`,
			beforeNearly: (rounds: number) =>
				`Budget fast erreicht: reicht für höchstens ${rounds === 1 ? "1 Anfrage" : `${rounds} Anfragen`}. Eine Antwort, die mehr braucht, endet mit einem Fehler und kostet bis dahin.`,
			shut: by({
				off: "Die Rechte der KI stehen auf „Aus“. Ein Besitzer ändert das in den Einstellungen.",
				reached:
					"Das Monatsbudget reicht für keine weitere Anfrage. Es wird nichts gesendet. Ein Besitzer ändert Budget, Ausgabegrenze oder Modell.",
				noPrice: "Das Modell hat keinen Preis. Mit Monatsbudget fragt das Backend nur Modelle mit Preis.",
			}),
			asked: (kind: string, code: string): string =>
				({
					busy: "Eine andere Frage dieses Tisches läuft. Diese wurde nicht gesendet.",
					moved:
						code === "CONVERSATION"
							? "Am Tisch wurde inzwischen ein anderes Gespräch geöffnet. Die Frage wurde nicht gesendet."
							: code === "BACKEND"
								? "Der Tisch fragt jetzt ein anderes Backend. Die Frage wurde nicht gesendet."
								: "Modell oder Schlüssel haben sich geändert. Die Frage wurde nicht gesendet. Modell und Preis prüfen.",
					draft: "Der Entwurf hat sich geändert. Die Frage wurde nicht gesendet. Bezug neu lesen.",
					budget: "Das Monatsbudget reicht für die Frage nicht. Sie wurde nicht gesendet.",
					noPrice: "Das Modell hat keinen Preis. Die Frage wurde nicht gesendet.",
					off: "Die Rechte der KI stehen auf „Aus“. Die Frage wurde nicht gesendet.",
					notSent: "Die Frage wurde nicht gesendet.",
					refused: "Die Frage wurde abgelehnt und ging an kein Modell.",
				})[kind] ?? kind,

			subject: subject({
				config: "Parameter",
				lauf: "Lauf",
				phase: "Phase",
				log: "Protokolleintrag",
				artefakt: "Datei",
				scan: "Scan-Wert",
				live: "Bild im Live-Editor",
			}),
			subjectReading: "Bezug wird gelesen …",
			subjectRemove: "Entfernen",
			subjectAgain: "Bezug neu lesen",
			along: (form: string) => `Geht mit: ${form}`,
			alongHint:
				"Stand des Backends von jetzt. Beim Senden liest es ihn noch einmal. Ein Bild wird nicht mitgeschickt.",
			draftAlong: "Geht als Entwurf mit, nicht gespeichert",
			draftMoved: "Der Entwurf hat sich seit dem Lesen des Bezugs geändert.",
			lookRefused: "Als Bezug nicht verfügbar.",

			parameter: "Parameter",
			saved: "Gespeichert",
			draft: "Entwurf",
			proposed: "Vorschlag",
			cardState: by({
				reading: "Stand wird gelesen",
				waiting: "offen",
				running: "wird angewendet",
				applied: "angewendet",
				dismissed: "verworfen",
				expired: "abgelaufen",
				gone: "nicht mehr im Backend",
				unread: "Stand nicht lesbar",
				sent: "hier ausgeführt, im Backend noch offen",
			}),
			cardUntil: (time: string) => `offen bis ${time}`,
			cardEffect: by({
				tc_config_vorschlag: "schlägt Config-Werte vor.",
				tc_lauf_starten: "würde einen Lauf starten.",
				tc_lauf_fortsetzen: "würde einen Lauf fortsetzen und seine Ergebnisse ab dieser Phase überschreiben.",
				tc_lauf_stoppen: "würde einen Lauf stoppen.",
				tc_live_editor: "würde das bearbeitete Bild in den Laufordner exportieren.",
			}),
			cardTarget: (name: string) => `Ziel: ${name}`,
			cannotTake: "Vom Schema nicht erlaubt oder unbekannt.",
			programOwner: "Nennt ein Programm, das das Backend ausführt: Das übernimmt nur ein Besitzer dieses Pi.",
			tooLongValue: (most: number) => `Zu lang für die Anzeige (über ${most} Zeichen).`,
			locked: by({
				long: "Die Karte enthält einen Wert, der für eine Prüfung hier zu lang ist. Keiner ihrer Werte lässt sich hier übernehmen oder speichern.",
				odd: "Die Karte enthält Einträge, die sich nicht eindeutig anzeigen lassen. Keiner ihrer Werte lässt sich hier übernehmen oder speichern.",
			}),
			take: (n: number) => (n === 1 ? "1 Wert in den Entwurf übernehmen" : `${n} Werte in den Entwurf übernehmen`),
			takeHint:
				"Übernommene Werte werden Änderungen im Entwurf des Tisches und wie jede andere gespeichert. Die Karte wird danach im Backend verworfen, damit sie nicht ein zweites Mal angewendet wird.",
			applyCard: "Direkt speichern …",
			applyDrafted:
				"Direkt speichern geht nur ohne offene Änderungen. Die Werte lassen sich in den Entwurf übernehmen.",
			applyNotAll:
				"Direkt speichern geht nur mit Werten, die das Schema erlaubt, und ohne Programme, die das Backend ausführt. Werte lassen sich in den Entwurf übernehmen.",
			applyAsk: (n: number) =>
				`${n === 1 ? "Diesen Wert" : `Diese ${n} Werte`} als Config des Backends speichern? Der nächste gestartete Lauf verwendet sie, auch aus der Oberfläche von tile_compile.`,
			applyNow: "Jetzt speichern",
			cardNo: (why: string, what: string): string =>
				({
					export: "Diese Karte des Live-Editors lässt sich von hier nicht ausführen.",
					yaml: "Die Karte bringt eine ganze Config mit, die ein Start oder eine Fortsetzung von hier weglassen würde. Ihre Werte lassen sich in den Parametern eintragen.",
					revision:
						"Die Karte bezieht sich auf einen früheren Stand der Config, den eine Fortsetzung von hier weglassen würde. Die Werte lassen sich in den Parametern eintragen.",
					more: `Die Karte enthält eine Angabe, die das Plugin nicht kennt: ${what}`,
					unreadable: `Ein Teil der Karte fehlt, ist zu lang oder nicht lesbar: ${what}`,
					phase: `Ab dieser Phase lässt sich kein Lauf fortsetzen: ${what || "–"}`,
					folders: `Die Karte nennt ${what} Ordner. Ein neuer Lauf von hier nimmt einen.`,
					pattern: `Die Karte nimmt nur einen Teil der Dateien (${what}). Ein neuer Lauf von hier nimmt alle eines Ordners.`,
					noRun: `Das Backend führt diesen Lauf nicht auf: ${what}`,
					twoRuns: `Mehr als ein Lauf hat die Kennung ${what}. Welcher gemeint ist, sagt die Karte nicht.`,
					mode: `Die Karte geht vom Farbmodus ${what} aus, die gespeicherte Config hat einen anderen. Geändert und gespeichert wird er in den Parametern.`,
					filters: `Bei den Lights stehen Filter (${what}), jeder wäre ein eigener Lauf. Die Karte meint einen Lauf über den Ordner.`,
				})[why] ?? "Im Plugin noch nicht ausführbar.",
			cardOpens: "Öffnet die eigene Prüfung des Tisches. Gesendet wird erst, wenn es dort bestätigt ist.",
			cardShows: (run: string) => `Der Tisch zeigt dann ${run}, für alle.`,
			toResume: (phase: string) => `Fortsetzung ab ${phase} prüfen`,
			toExport: "Zum Export",
			toStart: "Neuen Lauf prüfen",
			lightsOf: (of: string): string => ({ folder: "Ordner", name: "Name des Laufs" })[of] ?? "Lights",
			atTable: "Tisch",
			lightsFirst:
				"Die Lights des Tisches sind andere. Werden die der Karte übernommen, ändert das sie für alle am Tisch.",
			lightsTake: "In die Lights übernehmen",
			carriedFrom: (title: string) => `Vorbelegt aus der Karte der KI „${title}“.`,
			carriedEnds: "Sobald gesendet wurde, wird die Karte verworfen.",
			differs: "Weicht vom Vorschlag der Karte ab. Senden ist möglich, die Karte bleibt dann offen.",
			differsBy: (of: string, card: string, sent: string): string => {
				if (of === "config") return `Config: mit offenen Änderungen (${sent}); die Karte hat keine`;
				if (of === "filter") return `Filter: ${sent}; die Karte nimmt den ganzen Ordner`;
				const name = { phase: "Phase", folder: "Ordner", name: "Name des Laufs", mode: "Farbmodus" }[of] ?? of;
				return `${name}: ${sent || "–"}; die Karte hat ${card || "–"}`;
			},
			carriedDrop: "Ohne die Karte weiter",
			carriedOther: (run: string) => `Die Karte meint einen anderen Lauf als den, den der Tisch jetzt zeigt: ${run}`,
			resumeSent: (run: string, phase: string) => `Lauf ${run} ab ${phase} fortgesetzt`,
			startSent: (run: string, folders: string, changes: string) =>
				`Lauf ${run} über ${folders} gestartet, mit ${changes === "" ? "der gespeicherten Config" : `offenen Änderungen an der gespeicherten Config (${changes})`}`,
			stopSent: (run: string) => `Stopp des Laufs ${run} angefordert`,
			stopWent: "Stopp angefordert.",
			sentOther: (title: string, what: string, by: string, unclear: boolean) =>
				`Hinweis zur Karte „${title}“: Der Tisch hat etwas anderes gesendet, als sie vorschlägt: ${what}${unclear ? " (keine Antwort, die Wirkung ist offen)" : ""}. ${by}. Die Karte ist noch offen.`,
			sentNote: (title: string, what: string, unclear: boolean) =>
				`Hinweis zur Karte „${title}“: vom Tisch selbst ausgeführt und deshalb verworfen: ${what}${unclear ? ". Es kam keine Antwort, die Wirkung ist offen" : ""}`,
			dismiss: "Verwerfen",
			cancel: "Nicht jetzt",
			takenNote: (title: string, list: string) =>
				`Hinweis zur Karte „${title}“: in den Entwurf des Tisches übernommen, noch nicht gespeichert: ${list}`,
			takenAs: by({
				taken: "In den Entwurf übernommen.",
				open: "In den Entwurf übernommen. Die Karte ist im Backend noch offen: dort nicht zusätzlich anwenden.",
				none: "Kein Wert gewählt.",
				failed: "Nichts übernommen.",
				locked: "Nichts übernommen: Die Karte lässt sich hier nicht prüfen.",
				moved: "Nichts übernommen: Der Tisch fragt jetzt ein anderes Backend.",
			}),
			appliedAs: by({
				applied: "Als Config des Backends gespeichert.",
				dismissed: "Verworfen.",
				refused: "Nicht ausgeführt.",
				draftOpen: "Nicht ausgeführt: Der Entwurf hat offene Änderungen.",
				locked: "Nicht ausgeführt: Die Karte lässt sich hier nicht prüfen.",
				program:
					"Nicht ausgeführt: Die Karte nennt ein Programm, das das Backend ausführt. Das geht nur über den Entwurf.",
				notAllowed: "Nicht ausgeführt: Die Karte enthält etwas, das das Schema nicht kennt oder nicht erlaubt.",
				moved: "Nicht ausgeführt: Der Tisch fragt jetzt ein anderes Backend.",
				notHere: "Im Plugin noch nicht ausführbar.",
				unclear:
					"Keine Antwort des Backends. Ob die Karte angewendet wurde, ist unbekannt; sie wird nicht erneut gesendet. Die Config wird neu gelesen.",
			}),
			cardNow: (state: string): string =>
				({
					applied: "Nicht möglich: Die Karte ist schon angewendet.",
					dismissed: "Nicht möglich: Die Karte ist verworfen.",
					expired: "Nicht möglich: Die Karte ist abgelaufen.",
					running: "Nicht möglich: Die Karte wird gerade angewendet.",
					sent: "Nicht möglich: Die Karte wurde von hier schon ausgeführt.",
					other: "Nicht möglich: Die Karte verlangt etwas anderes als das hier.",
				})[state] ??
				codes.de[state] ??
				"Nicht möglich: Das Backend hat die Karte nicht mehr.",

			talksSearch: "Titel und Texte durchsuchen",
			talksHint:
				"Gespräche des Backends, auch die aus der Oberfläche von tile_compile. Ein geöffnetes zeigt der Tisch allen.",
			talksNone: "Die Liste ist leer.",
			more: "Weitere",
			remove: "Löschen",
			removeTalk: (title: string) => `„${title}“ löschen`,
			removeNow: "Endgültig löschen",

			learnedHint:
				"Was das Backend von jedem Lauf zum Lernen aufbewahrt. Es wird nur gelesen; allein das Ausschließen eines Laufs ändert etwas.",
			learnedNone: "Kein Lauf im Archiv.",
			learnedStatus: (status: string) => status || "Status unbekannt",
			issues: (n: number) => (n === 1 ? "1 Auffälligkeit" : `${n} Auffälligkeiten`),
			filesState: by({
				available: "Laufordner vorhanden",
				deletion_pending: "Laufordner wird gelöscht",
				deleted: "Laufordner gelöscht",
				delete_failed: "Laufordner nicht vollständig gelöscht",
				missing: "Laufordner nicht gefunden",
			}),
			snapshots: "Schnappschüsse",
			excludeRun: "Nicht zum Lernen verwenden",
			includeRun: "Wieder zum Lernen verwenden",
			excludeAsk: "Diesen Lauf von dem ausschließen, woraus das Backend lernt?",
			includeAsk: "Diesen Lauf wieder zum Lernen verwenden?",
			excludeWhy: "Grund",
			exclusion: by({
				test_run: "Testlauf",
				invalid_data: "Daten nicht verwendbar",
				unreliable_measurements: "Messwerte zweifelhaft",
				user_choice: "Auf eigenen Wunsch",
			}),
			excludedFor: (why: string) =>
				`ausgeschlossen: ${{ test_run: "Testlauf", invalid_data: "Daten nicht verwendbar", unreliable_measurements: "Messwerte zweifelhaft", user_choice: "auf eigenen Wunsch" }[why] ?? why}`,

			settingsHint: (backend: string) =>
				`Einstellungen des ganzen Backends unter ${backend}: Sie gelten auch für die Oberfläche von tile_compile.`,
			changed: by({
				saved: "Gespeichert.",
				moved: "Nicht gespeichert: Einstellungen oder Backend haben sich geändert. Gezeigt wird der aktuelle Stand.",
				notLocal:
					"Nicht gesendet: Ein Schlüssel geht nur an ein Backend auf dem Rechner, auf dem Pi läuft. Bei einem anderen dort setzen.",
				refused: "Nicht gespeichert.",
				unclear: "Keine Antwort des Backends. Gezeigt wird, was es jetzt hat.",
			}),
			modeTitle: "Rechte der KI",
			modeCapped: (mode: string) => `Eine Umgebungsvariable des Backends erlaubt höchstens: ${mode}`,
			budgetLabel: "Budget je Monat in USD",
			budgetHint: "Leer: kein Budget. Ist es erreicht, sendet das Backend keine Fragen mehr an ein Modell.",
			save: "Speichern",
			limits: "Grenzen je Frage",
			limit: by({
				rounds: "Anfragen je Frage",
				outputTokens: "Längste Ausgabe einer Anfrage (Tokens)",
				seconds: "Längste Dauer (Sekunden)",
			}),
			range: (low: number, high: number) => `${low} bis ${high}`,
			limitsHint: "Das Backend reserviert vor jeder Anfrage den Preis der ganzen Ausgabegrenze.",
			prices: "Preise",
			pricesHint: "Beträge in USD für 1.000.000 Tokens. Ein leeres Cache-Feld übernimmt den Betrag der Eingabe.",
			pricesWaiting: (n: number) =>
				`Bei ${n === 1 ? "einem Modell" : `${n} Modellen`} ist der Preis von Pi eingetragen und noch nicht gespeichert. Speichern übernimmt alle.`,
			noTiers:
				"Dieses Backend hat die gesendeten Preisstufen weggelassen: Große Anfragen kosten mehr, als es rechnet. Ein neueres tile_compile übernimmt sie, sobald die Preise noch einmal gespeichert werden.",
			priceStand: by({
				same: "Preis von Pi",
				filled: "von Pi, noch nicht gespeichert",
				tiers: "Preis von Pi; dem Backend fehlen die Stufen",
				own: "eigener Preis",
			}),
			priceChanged: "Pis Liste hat sich seit dem letzten Speichern geändert.",
			priceInPi: (input: number, output: number) => `In Pi: ${input} Eingabe, ${output} Ausgabe`,
			priceWas: (was: number) => `gespeichert: ${was}`,
			priceWasEmpty: "gespeichert: leer",
			takePrice: "Preis von Pi nehmen",
			keepPrice: "Gespeicherten Preis behalten",
			tierFrom: (from: string) => `Anfragen mit mindestens ${from} Tokens Eingabe`,
			priceOf: by({
				input: "Eingabe",
				output: "Ausgabe",
				cacheWrite: "In den Cache",
				cacheRead: "Aus dem Cache",
			}),
			offers: "Anbieter",
			addOffer: (name: string) => `${name} hinzufügen`,
			openaiName: "OpenAI-kompatibel",
			offerName: "Name",
			offerAddress: "Adresse",
			addressHint: (api: string): string =>
				api === "anthropic"
					? "Nur der Rechner (https://api.anthropic.com): Den Pfad ergänzt das Backend."
					: "Rechner und Version. OpenAI: https://api.openai.com/v1, Ollama auf dem Rechner des Backends: http://127.0.0.1:11434/v1",
			models: "Modelle",
			modelsHint: "Eines je Zeile.",
			loadModels: "Liste des Anbieters abrufen (kostenlos)",
			addModel: "Eines der Modelle des Anbieters übernehmen",
			offerFlag: by({
				needsKey: "nur mit Schlüssel nutzbar",
				images: "nimmt Bilder als Eingabe an",
				eagerInput:
					"Werkzeugaufrufe streamen (eager_input_streaming; ohne Haken für einen Proxy, der das Feld nicht kennt)",
			}),
			effortField: "Anfragefeld, das den Effort trägt",
			effortFieldHint: "Häufig reasoning_effort. Ohne Namen bleibt der Effort aus der Anfrage heraus.",
			removeOffer: "Entfernen",
			saveFirst: "Das Schlüsselfeld erscheint nach dem Speichern des Anbieters.",
			key: "Schlüssel",
			keyHint: (backend: string, address: string) =>
				`Geht an das Backend ${backend} und wird nie wieder angezeigt. Das Backend sendet ihn nur an ${address}.`,
			keyAddress: "Erst die Adresse speichern: Der Schlüssel wird an sie gebunden.",
			keyFar:
				"Gesperrt: Das Backend liegt nicht auf dem Rechner, auf dem Pi läuft, und ein Schlüssel geht nicht über das Netz. Dort setzen.",
			setKey: "Schlüssel setzen",
			removeKey: "Schlüssel entfernen",
			probe: "Modell testen …",
			probeAsk: "Der Test stellt dem Modell eine kurze Frage. Er kostet einige Tokens, auch bei erreichtem Budget.",
			probeNow: "Jetzt testen (kostet Tokens)",
			probeOk: (ms: number) => `Das Modell hat nach ${ms} ms geantwortet.`,

			wireSubject: "Bezug",
			wireSubjectWhy:
				"Worauf sich eine Frage bezieht, geht mit ihr mit: nur nach Druck auf „KI dazu fragen“ und vor dem Senden sichtbar.",
			wireNone: "In diesem Gespräch noch kein Bezug.",
			wireProposal: "Vorschlag",
			wireNoProposal: "Noch kein Vorschlag.",
			wireProposalWhy: "Vorgeschlagene Werte kommen nur durch einen Druck auf der Karte in den Entwurf.",

			textDraft: (list: string) => `Offene Änderungen des Tisches, ein Entwurf, nicht gespeichert:\n${list}`,
			textCheck: (title: string, run: string) => `Prüfpunkt des Laufs ${run}: ${title}`,
			textFrame: (frame: number, run: string) => `Frame ${frame} des Laufs ${run}:`,
			textComparison: (list: string) => `Vergleich der Läufe ${list}:`,
			textConfigs: "Unterschiede ihrer Configs:",
			textMore: (n: number) => `und ${n} weitere`,
			askDraft: "KI zu den offenen Änderungen fragen",
		},
	},
	"ai",
);
