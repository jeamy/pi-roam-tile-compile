// The path of a parameter, or a run's name: with little room it breaks after a mark, not within a word.
import { Fragment } from "react";

export const Path = ({ of }: { readonly of: string }) =>
	of.split(/(?<=[._/-])/).map((part, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a part has no other name than its place
		<Fragment key={at}>
			{at > 0 && <wbr />}
			{part}
		</Fragment>
	));
