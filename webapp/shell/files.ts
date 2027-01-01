// The seam, for what a browser opens by itself. The page has the bytes: it gives them an address of its own.
import { readReport, runPath } from "../../backend/http.ts";
import { TableEditor } from "../../editor/own.ts";
import { TableFeed } from "../../own.server.ts";
import { TablePreview } from "../../preview/own.ts";
import { partsOf, sentAs } from "../../run-files.ts";
import type * as Pi from "../../shell/files.ts";
import { TableTools } from "../../tools/own.ts";
import { backendUrl, placed } from "../place.ts";
import { invalid } from "./objects.ts";

const MIME = { picture: "image/png", edit: "image/jpeg", preview: "image/png" } as const;
/** The addresses kept: the oldest goes, and its bytes with it. */
const KEPT = 60;
const HELD = 32 * 1024 * 1024;
/** What a run's file or log is, when it is shown; undefined for what the backend itself hands out. */
async function ofRun(of: "run-file" | "log" | "log-file", table: At, key: string, ctx: Context) {
	const [id, dir, path] = partsOf(key) ?? [];
	if (id === undefined || dir === undefined) return undefined;
	const feed = await ctx.get(TableFeed, { table });
	if (of !== "run-file") {
		const text = await feed.runLog({ run: { id, dir } }, ctx);
		return text === null ? undefined : new Blob([text], { type: "text/plain;charset=utf-8" });
	}
	if (path === undefined) return undefined;
	const run = { id, dir };
	const at = await feed.runFileAt({ run, path }, ctx);
	if (at === null) return undefined;
	const { mime, shown } = sentAs(path);
	// What is saved, or too large to be held here, the browser takes from the backend.
	const bytes =
		shown && at.size <= HELD
			? await readReport(at.address, run, path, ctx.abortSignal ?? AbortSignal.timeout(180_000))
			: null;
	if (bytes === null)
		return placed(
			backendUrl(runPath({ id, dir }, `artifacts/raw/${path.split("/").map(encodeURIComponent).join("/")}`)),
		).href;
	return mime.startsWith("text/html") ? pageOf(bytes) : new Blob([new Uint8Array(bytes)], { type: mime });
}
/** A page from a run's folder, which may do nothing here. */
const pageOf = (bytes: Uint8Array) => new Blob([framed(new TextDecoder().decode(bytes))], { type: "text/html" });
type At = Parameters<typeof Pi.fileUrl>[2];
type Context = Parameters<typeof Pi.fileUrl>[4];
const addresses = new Map<string, string>();

/** Nothing here is asked for from outside the page. */
export const serveFiles: typeof Pi.serveFiles = () => {};

export const fileUrl: typeof Pi.fileUrl = async (of, _workspace, table, key, ctx) => {
	if (of === "run-file" || of === "log" || of === "log-file") {
		// Read anew each time: a run's files change while it goes on.
		const made = await ofRun(of, table, key, ctx);
		if (made === undefined) throw invalid("args", "tile-compile: there is no such file");
		return typeof made === "string" ? made : kept(`${of} ${key}`, made);
	}
	const name = `${of} ${key}`;
	const known = addresses.get(name);
	if (known !== undefined) {
		addresses.delete(name);
		addresses.set(name, known);
		return known;
	}
	const read = async (): Promise<Uint8Array | null> => {
		if (of === "edit") return (await ctx.get(TableEditor, { table })).picture({ key }, ctx);
		if (of === "preview") return (await ctx.get(TablePreview, { table })).picture({ key }, ctx);
		if (of === "stack-report") return (await ctx.get(TableTools, { table })).report({ key }, ctx);
		return (await ctx.get(TableFeed, { table })).file({ of, key }, ctx);
	};
	const bytes = await read();
	if (bytes === null) throw invalid("args", `tile-compile: there is no file ${name}`);
	const blob =
		of === "report" || of === "stack-report" ? pageOf(bytes) : new Blob([new Uint8Array(bytes)], { type: MIME[of] });
	return kept(name, blob);
};

/** An address for `blob`, in the place of an earlier one of that name. */
function kept(name: string, blob: Blob): string {
	const before = addresses.get(name);
	if (before !== undefined) URL.revokeObjectURL(before);
	addresses.delete(name);
	const url = URL.createObjectURL(blob);
	addresses.set(name, url);
	for (const [old, gone] of addresses) {
		if (addresses.size <= KEPT) break;
		addresses.delete(old);
		URL.revokeObjectURL(gone);
	}
	return url;
}

/**
 * A page from a run's folder may not act as this one: it lies in a frame that has an origin of its own, runs no script,
 * loads nothing and sends nothing.
 */
function framed(report: string): string {
	const rules = ["default-src 'none'", "style-src 'unsafe-inline'", "img-src data:", "font-src data:"].join("; ");
	const [type = ""] = /^\s*<!doctype[^>]*>/i.exec(report) ?? [];
	const inside = `${type}<meta http-equiv="Content-Security-Policy" content="${rules}">${report.slice(type.length)}`;
	const quoted = inside.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
	const style = "html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}";
	return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${rules}"><style>${style}</style><iframe sandbox srcdoc="${quoted}"></iframe>`;
}
