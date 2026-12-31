// An AI's Markdown read into pieces, within a bound: the reader looks at each mark of emphasis against all others of its
// paragraph, so a text made of marks alone would hold the page up for seconds.
import { Marked, type Token } from "marked";

const reader = new Marked();
/** What takes the reader time by its number. Ordinary text has some hundred in a paragraph at most. */
const MARKS = /[*_~`[\]<>!]/g;
const IN_PARAGRAPH = 2000;
const IN_ALL = 12_000;

/** The pieces of `text`, undefined where it is better shown as it is. */
export function piecesOf(text: string): readonly Token[] | undefined {
	let all = 0;
	for (const paragraph of text.split(/\n[ \t]*\n/)) {
		const marks = paragraph.match(MARKS)?.length ?? 0;
		all += marks;
		if (marks > IN_PARAGRAPH || all > IN_ALL) return undefined;
	}
	try {
		return reader.lexer(text);
	} catch {
		return undefined;
	}
}
