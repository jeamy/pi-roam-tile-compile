// Text of another process as plain text: nothing in it may steer what shows it.

// Terminal sequences: colours and cursor moves (CSI), titles and links (OSC), and the short ones.
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is taken out
const SEQUENCES = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\u001b[@-Z\\-_]/g;
// Control characters but tab and line feed, and those that turn the direction text is read in.
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is taken out
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

export const plain = (text: string): string =>
	text.replace(SEQUENCES, "").replace(/\r\n?/g, "\n").replace(CONTROLS, "");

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
