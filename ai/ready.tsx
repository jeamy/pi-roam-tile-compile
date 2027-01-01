// Ready questions for what a question is about: a press writes one into the empty question, and Send alone sends it.
import { Button } from "@earendil-works/elanor-react";
import { tileCompilePlugin } from "../plugin.ts";
import { useMessages } from "../shell/page.ts";
import type { Subject } from "./model.ts";
import styles from "./side.module.css";

const readyMessages = tileCompilePlugin.messages(
	{
		en: {
			ready: "Ready questions",
			param1: "What does this do?",
			param2: "Which value suits my data?",
			run1: "How does it stand?",
			run2: "What went wrong?",
			phase1: "What does this phase do?",
			phase2: "Why is it like this?",
			log1: "What does this line mean?",
			log2: "Is this a problem?",
			file1: "What kind of file is this?",
			file2: "What does it say about the run?",
			edit1: "What would you do next?",
			edit2: "Which steps are applied so far?",
		},
		de: {
			ready: "Fertige Fragen",
			param1: "Was bewirkt das?",
			param2: "Welcher Wert passt zu meinen Daten?",
			run1: "Wie ist der Stand?",
			run2: "Was ist schiefgegangen?",
			phase1: "Was macht diese Phase?",
			phase2: "Warum ist das so?",
			log1: "Was bedeutet diese Zeile?",
			log2: "Ist das ein Problem?",
			file1: "Was ist das für eine Datei?",
			file2: "Was sagt sie über den Lauf?",
			edit1: "Was würdest du als Nächstes tun?",
			edit2: "Welche Schritte sind bisher angewendet?",
		},
	},
	"ready",
);

export function ReadyQuestions(props: { readonly of: Subject["kind"]; readonly onTake: (question: string) => void }) {
	const r = useMessages(readyMessages).t;
	return (
		<fieldset aria-label={r("ready")} className={styles.ready} data-ai-ready="">
			{([1, 2] as const)
				.map((n) => r(`${props.of}${n}`))
				.map((question) => (
					<Button density="compact" hierarchy="secondary" key={question} onClick={() => props.onTake(question)}>
						{question}
					</Button>
				))}
		</fieldset>
	);
}
