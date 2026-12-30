// The routes for what a browser opens by itself: the shown run's result picture, and the HTML report the backend once
// made of it, for whoever may read the table. An address names no file: it holds the key of the one the table shows, and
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
import { TableId, TableKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { TableFeed } from "./own.server.ts";
import { tileCompilePlugin } from "./plugin.ts";

type FileName = "picture" | "report";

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

const SERVED: Readonly<Record<FileName, { mime: string; headers: Readonly<Record<string, string>> }>> = {
	picture: { mime: "image/png", headers: { "Cache-Control": "private, max-age=3600" } },
	report: {
		mime: "text/html",
		headers: { "Cache-Control": "private, no-store", "Content-Security-Policy": REPORT_CSP },
	},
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
	for (const name of ["picture", "report"] as const) {
		contribute(host, tileCompilePlugin.id(name), (self) => {
			const route = `GET ${tileCompilePlugin.route(name)}/:workspace/:table/:key`;
			self.contribute(Http, { routes: { [route]: { handler: (request, ctx) => file(name, request, ctx) } } });
		});
	}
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
		if (held.pictureUrl === undefined) return { kind: "error", status: 403 };
		const feed = await ctx.get(TableFeed, { table: table as TableId });
		const bytes = await feed.file({ of, key: key ?? "" }, ctx);
		if (bytes === null) return { kind: "error", status: 404 };
		// Read withdrawn while the backend answered.
		if (held.pictureUrl === undefined || held.state.value.kind !== "live") return { kind: "error", status: 403 };
		return {
			kind: "bytes",
			mime: SERVED[of].mime,
			size: bytes.byteLength,
			inline: true,
			read: async (offset, length) => bytes.subarray(offset, offset + length),
			headers: SERVED[of].headers,
		};
	} catch (error) {
		if (error instanceof BackendFailure || isChordError(error)) return { kind: "error", status: 502 };
		throw error;
	} finally {
		held.release();
	}
}
