// What an AI writes, drawn without trusting it: its Markdown is read into pieces, and only the pieces known here are
// drawn, as text. HTML in it is shown as it was typed. A picture isn't loaded, and a link is told, not made: an address
// the model writes may carry something of the runs away.
import type { Token, Tokens } from "marked";
import { Fragment, memo, type ReactNode, useDeferredValue, useMemo } from "react";
import styles from "./ai.module.css";
import { piecesOf } from "./pieces.ts";

/** Nested deeper than anyone writes it is shown as it is. */
const DEEP = 12;

export const AiText = memo(function AiText({ text }: { readonly text: string }) {
	// Behind what is typed meanwhile: an answer that is being written is read anew with every part of it.
	const read = useDeferredValue(text);
	const tokens = useMemo(() => piecesOf(read), [read]);
	return (
		<div className={styles.text} data-ai-text="" data-selectable="">
			{tokens === undefined ? <p className={styles.typed}>{read}</p> : drawn(tokens, 0)}
		</div>
	);
});

const drawn = (tokens: readonly Token[], depth: number) =>
	tokens.map((one, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a text's pieces have no other name
		<Piece at={depth} key={at} of={one} />
	));

function Piece({ of, at }: { readonly of: Token; readonly at: number }): ReactNode {
	const inner = (tokens: readonly Token[] | undefined, text: string) =>
		tokens === undefined || at >= DEEP ? plainly(text) : drawn(tokens, at + 1);
	switch (of.type) {
		case "space":
			return null;
		case "heading":
			return <h5>{inner(of.tokens, of.text)}</h5>;
		case "paragraph":
			return <p>{inner(of.tokens, of.text)}</p>;
		case "blockquote":
			return <blockquote>{inner(of.tokens, of.text)}</blockquote>;
		case "code":
			return (
				<pre>
					<code>{of.text}</code>
				</pre>
			);
		case "list": {
			// Cast: Marked types a token's fields by its `type` alone.
			const { ordered, start, items } = of as Tokens.List;
			const list = items.map((item, n) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: as above
				<li key={n}>{inner(item.tokens, item.text)}</li>
			));
			return ordered ? <ol start={Number(start) || 1}>{list}</ol> : <ul>{list}</ul>;
		}
		case "table": {
			const { header, rows } = of as Tokens.Table;
			return (
				<div className={styles.wide}>
					<table>
						<thead>
							<tr>
								{header.map((cell, n) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: as above
									<th key={n} scope="col">
										{inner(cell.tokens, cell.text)}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{rows.map((row, y) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: as above
								<tr key={y}>
									{row.map((cell, x) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: as above
										<td key={x}>{inner(cell.tokens, cell.text)}</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			);
		}
		case "escape":
			return plainly(of.text);
		case "hr":
			return <hr />;
		case "br":
			return <br />;
		case "strong":
			return <b>{inner(of.tokens, of.text)}</b>;
		case "em":
			return <em>{inner(of.tokens, of.text)}</em>;
		case "del":
			return <del>{inner(of.tokens, of.text)}</del>;
		case "codespan":
			return <code>{of.text}</code>;
		case "checkbox":
			return of.checked ? "☑ " : "☐ ";
		case "link":
			return of.text === of.href ? (
				<code>{of.href}</code>
			) : (
				<>
					{inner(of.tokens, of.text)} (<code>{of.href}</code>)
				</>
			);
		case "image":
			return (
				<>
					{of.text} (<code>{of.href}</code>)
				</>
			);
		case "text":
			return <Fragment>{"tokens" in of ? inner(of.tokens, of.text) : plainly(of.text)}</Fragment>;
		default:
			// HTML, and whatever Marked learns: as it was typed.
			return of.raw;
	}
}

const ENTITIES: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	"#39": "'",
	nbsp: "\u00a0",
};
const plainly = (text: string) => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]!);
