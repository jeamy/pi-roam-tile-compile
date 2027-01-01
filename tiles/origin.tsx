// Where a run came from: a mark beside its name in the list, and what the AI or an MCP client did to it.

import type { RunOrigin } from "../contract.ts";
import { filesMessages } from "../files-messages.ts";
import { useMessages } from "../shell/page.ts";
import { dayAndTime } from "../words.ts";
import shared from "./tiles.module.css";

export function OriginMark({ origin }: { readonly origin: RunOrigin | undefined }) {
	const m = useMessages(filesMessages).t;
	if (origin === undefined) return null;
	const sources = new Set([origin.source, ...origin.actions.map(({ source }) => source)]);
	const names = [...sources].flatMap((source) => (source === "ki" ? m("markAi") : source === "mcp" ? "MCP" : []));
	if (names.length === 0) return null;
	return (
		<span className={shared.quiet} data-origin="">
			{names.join(", ")}
		</span>
	);
}

export function OriginActions({ origin }: { readonly origin: RunOrigin | undefined }) {
	const m = useMessages(filesMessages).t;
	if (origin === undefined) return null;
	return (
		<section className={shared.panel} data-origin-actions="">
			<h3>{m("aiActions")}</h3>
			{origin.source !== "" && <p>{m("startedBy", m("who", origin.source))}</p>}
			<ul>
				{origin.actions.map(({ what, source, at }) => (
					<li key={`${at} ${what}`}>
						{[at === "" ? "" : dayAndTime(at), what, m("who", source)].filter(Boolean).join(", ")}
					</li>
				))}
			</ul>
		</section>
	);
}
