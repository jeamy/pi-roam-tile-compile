// The picture route: the table's result picture for whoever may read the table. The address names no file: it holds the
// key of the picture the table shows, and any other key is 404.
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

const PATH = tileCompilePlugin.route("picture");

/** An address of the picture with `key` that signs in the caller's browser for it alone, for an hour. */
export async function pictureUrl(workspace: WorkspaceId, table: TableId, key: string, ctx: Ctx<PiRoamPrincipal>) {
	const { principal } = ctx;
	if (principal?.kind !== "person" || principal.signIn === undefined) {
		throw forbidden("tile-compile: the picture's address needs a person's sign-in", {
			message: messages.message("noSignIn"),
		});
	}
	const path = `${PATH}/${workspace}/${table}/${encodeURIComponent(key)}`;
	const signIns = await ctx.get(SignIns, {});
	return (await signIns.urlToken({ signIn: principal.signIn, path, lasts: "hour" }, ctx)).url;
}

export function servePictures(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, tileCompilePlugin.id("picture"), (self) => {
		self.contribute(Http, { routes: { [`GET ${PATH}/:workspace/:table/:key`]: { handler: picture } } });
	});
}

async function picture(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const { workspace, table, key } = request.params;
	if (checkValue(WorkspaceId, workspace) !== undefined || checkValue(TableId, table) !== undefined) {
		return { kind: "error", status: 400 };
	}
	let held: Reference<typeof TableKind.contract>;
	try {
		// Checked just above. Held as the person: who may not read the table gets no picture.
		held = await ctx.get(TableKind.contract, { workspace: workspace as WorkspaceId, thing: table as TableId });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	try {
		if (held.pictureUrl === undefined) return { kind: "error", status: 403 };
		const feed = await ctx.get(TableFeed, { table: table as TableId });
		const png = await feed.picture({ key: key ?? "" }, ctx);
		if (png === null) return { kind: "error", status: 404 };
		// Read withdrawn while the backend rendered.
		if (held.pictureUrl === undefined || held.state.value.kind !== "live") return { kind: "error", status: 403 };
		return {
			kind: "bytes",
			mime: "image/png",
			size: png.byteLength,
			inline: true,
			read: async (offset, length) => png.subarray(offset, offset + length),
			headers: { "Cache-Control": "private, max-age=3600" },
		};
	} catch (error) {
		if (error instanceof BackendFailure || isChordError(error)) return { kind: "error", status: 502 };
		throw error;
	} finally {
		held.release();
	}
}
