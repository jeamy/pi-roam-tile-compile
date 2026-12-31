// Text of another process as plain text: nothing in it may steer what shows it.

// Terminal sequences: colours and cursor moves (CSI), titles and links (OSC), and the short ones.
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is taken out
const SEQUENCES = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\u001b[@-Z\\-_]/g;
// Characters nobody sees: control characters but tab and line feed, those that turn the direction text is read in, those
// without a width, and the tags that spell a text of their own.
const UNSEEN =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for
	/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

export const plain = (text: string): string => text.replace(SEQUENCES, "").replace(/\r\n?/g, "\n").replace(UNSEEN, "");

/**
 * `text` with what nobody sees written out, as `\u202e`: for a value or a path that is decided on, where leaving such a
 * character out would show another one than is meant.
 */
export const visible = (text: string): string =>
	text.replace(UNSEEN, (one) => {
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
