// A client of one's own over MCP: where it connects, what to enter it with, and letting it read one subject for a while.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { ErrorLine, useAction, useHeld } from "../shell/page.ts";
import desk from "../tiles/desk.module.css";
import { clock } from "../words.ts";
import type { Settings } from "./model.ts";
import { AiTalk } from "./own.ts";
import styles from "./side.module.css";
import { useAi, useAiWords } from "./state.tsx";

const NONE = [] as const;

export function McpPart({ settings: { mcp, effective } }: { readonly settings: Settings }) {
	const a = useAiWords();
	const [everywhere, setEverywhere] = useState(false);
	const [copied, setCopied] = useState(false);
	if (mcp === undefined) return null;
	const token = mcp.token ? ' --header "Authorization: Bearer $TILE_COMPILE_MCP_TOKEN"' : "";
	const scope = everywhere ? "--scope user " : "";
	const command = `claude mcp add ${scope}--transport http tile-compile ${mcp.address}${token}`;
	const copy = () => navigator.clipboard.writeText(command).then(() => setCopied(true));
	return (
		<section className={desk.pane} data-ai-mcp="">
			<h3>{a("mcp")}</h3>
			<p className={desk.quiet}>{a("mcpHint")}</p>
			<code data-ai-mcp-address="" data-selectable="">
				{mcp.address}
			</code>
			<pre className={styles.command} data-ai-mcp-command="" data-selectable="">
				{command}
			</pre>
			<label className={styles.tick}>
				<input
					checked={everywhere}
					onChange={(event) => setEverywhere(event.currentTarget.checked)}
					type="checkbox"
				/>
				{a("mcpEverywhere")}
			</label>
			{/* A browser lets a page copy only over HTTPS or on its own machine: else the command is marked by hand. */}
			{navigator.clipboard !== undefined && (
				<Button density="compact" hierarchy="secondary" onClick={() => void copy()}>
					{a(copied ? "mcpCopied" : "mcpCopy")}
				</Button>
			)}
			{mcp.token && <p className={desk.quiet}>{a("mcpToken")}</p>}
			{effective === "off" && <p className={desk.warning}>{a("mcpOff")}</p>}
			{effective === "write" && !mcp.token && (
				<p className={desk.warning} data-ai-mcp-open="">
					{a("mcpOpen")}
				</p>
			)}
		</section>
	);
}

/** Lets an MCP client read what this question is about, for a quarter of an hour. */
export function ShareSubject({ subject }: { readonly subject: string }) {
	const a = useAiWords();
	const { where } = useAi();
	const hold = useHeld(AiTalk, where, NONE);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const sharing = useAction(held);
	const [shared, setShared] = useState<{ readonly id: string; readonly until: string }>();
	if (held === undefined) return null;
	const share = async () => {
		const result = await sharing.run((ctx) => held.plain.share({ ref: subject }, ctx));
		if (result.kind === "done") setShared(result.value);
	};
	return (
		<div data-ai-share="">
			{shared?.id === subject ? (
				<output data-ai-shared="">
					{a("shared", clock(shared.until))} <code data-selectable="">{shared.id}</code>
				</output>
			) : (
				<Button density="compact" hierarchy="tertiary" onClick={() => void share()} pending={sharing.pending}>
					{a("share")}
				</Button>
			)}
			<ErrorLine text={sharing.error} />
		</div>
	);
}
