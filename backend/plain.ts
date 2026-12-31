// Text of another process as plain text: nothing in it may steer what shows it.

// Terminal sequences: colours and cursor moves (CSI), titles and links (OSC), and the short ones.
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is taken out
const SEQUENCES = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\u001b[@-Z\\-_]/g;
// Characters nobody sees, by what Unicode says of them: control characters but tab and line feed, those that turn the
// direction text is read in, those a font leaves out, such as fillers, joiners and tags, and the breaks of lines.
const UNSEEN = /(?![\t\n])[\p{Cc}\p{Bidi_Control}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu;
// For what is decided on also whatever looks like a space and is none, and the marks of formats. The empty Braille
// pattern is a symbol to Unicode, and as empty as a space.
const UNCLEAR = /(?![\t\n ])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{White_Space}\u2800]/gu;

export const plain = (text: string): string => text.replace(SEQUENCES, "").replace(/\r\n?/g, "\n").replace(UNSEEN, "");

/**
 * `text` with what nobody sees, or takes for a space, written out, as `\u202e`: for a value or a path that is decided on, where leaving such a
 * character out would show another one than is meant.
 */
export const visible = (text: string): string =>
	text.replace(UNCLEAR, (one) => {
		const code = one.codePointAt(0)!.toString(16);
		return code.length > 4 ? `\\u{${code}}` : `\\u${code.padStart(4, "0")}`;
	});

const TAIL_LINES = 20;
const TAIL_CHARS = 2000;

/** The last lines of `text` as plain text, and whether something before them was left out. */
export function tailOf(text: string): { readonly text: string; readonly cut: boolean } {
	const whole = plain(text).trim();
	const lines = whole.split("\n").slice(-TAIL_LINES).join("\n");
	// By characters, not halves of them.
	const tail = lines.length <= TAIL_CHARS ? lines : lines.slice(-TAIL_CHARS).replace(/^[\udc00-\udfff]/, "");
	return { text: tail, cut: tail.length < whole.length };
}
