// A run's files and its log: what the folder holds, each to open or to save, the log line by line, and the folder itself
// where browser and backend are on one machine.

import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { AskAi } from "../ai/tile.tsx";
import type { RunRef } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { filesMessages } from "../files-messages.ts";
import { LARGEST_FILE } from "../run-files.ts";
import { keyOf } from "../run-key.ts";
import { isLoopback, isLoopbackAddress } from "../same-machine.ts";
import { ErrorLine, SearchField, useAction, useMessages } from "../shell/page.ts";
import { Path } from "./path.tsx";
import styles from "./run-files.module.css";
import shared from "./tiles.module.css";
import { useServed } from "./use-file.ts";

const SHOWN = /\.(png|jpe?g|html|txt|log|jsonl?|ya?ml|csv|md)$/i;
const LISTED = 100;

type File = { readonly path: string; readonly size: number };

export function RunFiles({ run: { id, dir } }: { readonly run: RunRef }) {
	// Another run is another list. Only what names it is sent: a listed run has more.
	return <Files key={keyOf({ id, dir })} run={{ id, dir }} />;
}

function Files({ run }: { readonly run: RunRef }) {
	const { arrange, read, address } = useDesk();
	const m = useMessages(filesMessages).t;
	const listing = useAction(arrange);
	const opening = useAction(arrange);
	const served = useServed(read);
	const [files, setFiles] = useState<readonly File[]>();
	const [query, setQuery] = useState("");
	const [folder, setFolder] = useState<boolean>();
	if (arrange === undefined) return null;
	const show = async () => {
		const result = await listing.run((ctx) => arrange.runFiles({ run }, ctx));
		if (result.kind === "done") setFiles(result.value);
	};
	const openFolder = async () => {
		const result = await opening.run((ctx) => arrange.openRunFolder({ run }, ctx));
		if (result.kind === "done") setFolder(result.value);
	};
	// The folder opens where the backend is: only of use to who sits there.
	const here = isLoopback(location.hostname) && isLoopbackAddress(address);
	const looked = query.trim().toLowerCase();
	const found = (files ?? []).filter(({ path }) => path.toLowerCase().includes(looked));
	return (
		<section className={shared.panel} data-run-files="">
			<h3>{m("files")}</h3>
			<div className={styles.actions}>
				<Button data-files-show="" hierarchy="secondary" onClick={() => void show()} pending={listing.pending}>
					{m("show")}
				</Button>
				{here && (
					<Button data-open-folder="" hierarchy="tertiary" onClick={() => void openFolder()}>
						{m("folder")}
					</Button>
				)}
			</div>
			{folder !== undefined && <output>{m(folder ? "folderOpened" : "folderRefused")}</output>}
			{files !== undefined && files.length === 0 && <p className={shared.quiet}>{m("none")}</p>}
			{files !== undefined && files.length > 0 && (
				<>
					<SearchField
						autoFocus={false}
						clearLabel={m("search")}
						data={{ "data-files-search": "" }}
						onChange={setQuery}
						placeholder={m("search")}
						value={query}
					/>
					<ul className={styles.list}>
						{found.slice(0, LISTED).map(({ path, size }) => (
							<li data-file={path} key={path}>
								<span className={styles.path}>
									<Path of={path} />
								</span>
								<span className={shared.quiet}>{m("size", size)}</span>
								<AskAi subject={{ kind: "file", run, path }} title={path} />
								{size > LARGEST_FILE ? (
									<span className={shared.quiet}>{m("large")}</span>
								) : (
									<Button
										data-file-get=""
										hierarchy="tertiary"
										onClick={() => {
											const url = (ctx: Parameters<typeof arrange.runFileUrl>[1]) =>
												arrange.runFileUrl({ run, path }, ctx);
											void (SHOWN.test(path) ? served.open(url) : served.save(url));
										}}
									>
										{m(SHOWN.test(path) ? "open" : "save")}
									</Button>
								)}
							</li>
						))}
					</ul>
					{found.length > LISTED && <p className={shared.quiet}>{m("more", found.length - LISTED)}</p>}
				</>
			)}
			<ErrorLine text={listing.error ?? opening.error ?? served.error} />
		</section>
	);
}

export function LogFile({ run: { id, dir } }: { readonly run: RunRef }) {
	const run = { id, dir };
	const { read } = useDesk();
	const m = useMessages(filesMessages).t;
	const served = useServed(read);
	if (read === undefined) return null;
	return (
		<div className={styles.actions}>
			<Button
				data-log-lines=""
				hierarchy="secondary"
				onClick={() => void served.open((ctx) => read.logUrl({ run, save: false }, ctx))}
			>
				{m("allLines")}
			</Button>
			<Button
				data-log-save=""
				hierarchy="tertiary"
				onClick={() =>
					void served.save((ctx) => read.logUrl({ run, save: true }, ctx), `${id.split("/").at(-1)}.log.jsonl`)
				}
			>
				{m("saveLog")}
			</Button>
			<ErrorLine text={served.error} />
		</div>
	);
}
