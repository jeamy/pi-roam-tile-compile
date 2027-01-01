// The routes for what a browser opens by itself: the shown run's result picture, the HTML report the backend once made of
// it, the previews and the live editor's pictures, for whoever may read the table. An address names no file: it holds the
// key of the one the table shows, and
// any other key is 404.
import {
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	forbidden,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { BackendFailure } from "./backend/failure.ts";
import { streamFile } from "./backend/http.ts";
import { type RunRef, TableId, TableKind } from "./contract.ts";
import { TableEditor } from "./editor/own.ts";
import { messages } from "./messages.ts";
import { TableFeed } from "./own.server.ts";
import { tileCompilePlugin } from "./plugin.ts";
import { TablePreview } from "./preview/own.ts";
import { partsOf, sentAs } from "./run-files.ts";
import { TableTools } from "./tools/own.ts";

type FileName = "picture" | "report" | "edit" | "preview" | "stack-report" | "run-file" | "log" | "log-file";

const HELD = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const LOG = { mime: "text/plain; charset=utf-8", headers: HELD };

/**
 * The report is a page from the run's folder, so it may not act as the Pi's own: the sandbox gives it an origin of its own,
 * without the reader's sign-in, no script in it runs, and it may load nothing and send nothing. Its text and pictures are
 * in the file; what its scripts would add, such as another language, is missing.
 */
const REPORT_CSP = [
	...["default-src 'none'", "style-src 'unsafe-inline'"],
	...["img-src data:", "font-src data:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"],
	"sandbox",
].join("; ");

const PAGE = {
	mime: "text/html",
	headers: { "Cache-Control": "private, no-store", "Content-Security-Policy": REPORT_CSP },
};
const SERVED: Readonly<Record<FileName, { mime: string; headers: Readonly<Record<string, string>> }>> = {
	picture: { mime: "image/png", headers: { "Cache-Control": "private, max-age=3600" } },
	edit: { mime: "image/jpeg", headers: { "Cache-Control": "private, max-age=3600" } },
	preview: { mime: "image/png", headers: { "Cache-Control": "private, max-age=3600" } },
	report: PAGE,
	"stack-report": PAGE,
	// Each file says itself what it is.
	"run-file": { mime: "application/octet-stream", headers: HELD },
	log: LOG,
	"log-file": LOG,
};

/** An address of the file with `key` that signs in the caller's browser for it alone, for an hour. */
export async function fileUrl(
	of: FileName,
	workspace: WorkspaceId,
	table: TableId,
	key: string,
	ctx: Ctx<PiRoamPrincipal>,
) {
	const { principal } = ctx;
	if (principal?.kind !== "person" || principal.signIn === undefined) {
		throw forbidden("tile-compile: the file's address needs a person's sign-in", {
			message: messages.message("noSignIn"),
		});
	}
	const path = `${tileCompilePlugin.route(of)}/${workspace}/${table}/${encodeURIComponent(key)}`;
	const signIns = await ctx.get(SignIns, {});
	return (await signIns.urlToken({ signIn: principal.signIn, path, lasts: "hour" }, ctx)).url;
}

export function serveFiles(host: FacetHost<PiRoamPrincipal>): void {
	// Cast: the names of `SERVED`.
	for (const name of Object.keys(SERVED) as FileName[]) {
		contribute(host, tileCompilePlugin.id(name), (self) => {
			const route = `GET ${tileCompilePlugin.route(name)}/:workspace/:table/:key`;
			self.contribute(Http, { routes: { [route]: { handler: (request, ctx) => file(name, request, ctx) } } });
		});
	}
}

async function bytesOf(
	of: Exclude<FileName, "run-file" | "log" | "log-file">,
	table: TableId,
	key: string,
	ctx: Ctx,
): Promise<Uint8Array | null> {
	if (of === "edit") return (await ctx.get(TableEditor, { table })).picture({ key }, ctx);
	if (of === "preview") return (await ctx.get(TablePreview, { table })).picture({ key }, ctx);
	if (of === "stack-report") return (await ctx.get(TableTools, { table })).report({ key }, ctx);
	return (await ctx.get(TableFeed, { table })).file({ of, key }, ctx);
}

type Read = (offset: number, length: number, ctx: Ctx) => Promise<Uint8Array>;
type Sent = {
	readonly size: number;
	readonly read: Read;
	readonly mime?: string;
	readonly download?: string;
	readonly isJpeg?: boolean;
};

const inHand = (bytes: Uint8Array) => ({
	size: bytes.byteLength,
	isJpeg: bytes[0] === 0xff,
	read: async (offset: number, length: number) => bytes.subarray(offset, offset + length),
});

/** A run's file passes from the backend to the browser as it comes: it is read in order, once. */
function passing(address: string, run: RunRef, path: string): Read {
	let next: ReturnType<typeof streamFile> | undefined;
	return async (_offset, length, ctx) => {
		next ??= streamFile(address, run, path, ctx.abortSignal ?? AbortSignal.timeout(3_600_000));
		return (await next)(length);
	};
}

/** What the log's and a run file's address name: `held` tells whether the reader may still have it. */
async function ofRun(of: FileName, table: TableId, key: string, ctx: Ctx): Promise<Sent | null> {
	const [id, dir, path] = partsOf(key) ?? [];
	if (id === undefined || dir === undefined) return null;
	const feed = await ctx.get(TableFeed, { table });
	const run = { id, dir };
	if (of !== "run-file") {
		const text = await feed.runLog({ run }, ctx);
		if (text === null) return null;
		const name = `${id.split("/").at(-1)}.log.jsonl`;
		return { ...inHand(new TextEncoder().encode(text)), ...(of === "log-file" ? { download: name } : {}) };
	}
	if (path === undefined) return null;
	const at = await feed.runFileAt({ run, path }, ctx);
	if (at === null) return null;
	const { mime, shown, name } = sentAs(path);
	return { size: at.size, read: passing(at.address, run, path), mime, ...(shown ? {} : { download: name }) };
}

async function sentOf(of: FileName, table: TableId, key: string, ctx: Ctx): Promise<Sent | null> {
	if (of === "run-file" || of === "log" || of === "log-file") return ofRun(of, table, key, ctx);
	const bytes = await bytesOf(of, table, key, ctx);
	return bytes === null ? null : inHand(bytes);
}

async function file(of: FileName, request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const { workspace, table, key } = request.params;
	if (checkValue(WorkspaceId, workspace) !== undefined || checkValue(TableId, table) !== undefined) {
		return { kind: "error", status: 400 };
	}
	let held: Reference<typeof TableKind.contract>;
	try {
		// Checked just above. Held as the person: who may not read the table gets nothing.
		held = await ctx.get(TableKind.contract, { workspace: workspace as WorkspaceId, thing: table as TableId });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	try {
		// A run's files are only for those who may ask for their list.
		const may = () => (of === "run-file" ? held.runFileUrl : held.pictureUrl) !== undefined;
		if (!may()) return { kind: "error", status: 403 };
		const sent = await sentOf(of, table as TableId, key ?? "", ctx);
		if (sent === null) return { kind: "error", status: 404 };
		// Read withdrawn while the backend answered.
		if (!may() || held.state.value.kind !== "live") return { kind: "error", status: 403 };
		const { size, read, download } = sent;
		const mime = sent.mime ?? SERVED[of].mime;
		return {
			kind: "bytes",
			// The backend's smaller sizes are JPEGs, and its whole pictures PNGs.
			mime: (of === "picture" || of === "preview") && sent.isJpeg === true ? "image/jpeg" : mime,
			size,
			...(download === undefined ? { inline: true as const } : { download }),
			read,
			// A page from the run's folder may not act as the Pi's own, whichever way it is opened.
			headers: mime.startsWith("text/html") ? PAGE.headers : SERVED[of].headers,
		};
	} catch (error) {
		if (error instanceof BackendFailure || isChordError(error)) return { kind: "error", status: 502 };
		throw error;
	} finally {
		held.release();
	}
}
