// The seam, for who may do what. Nobody signs in at the backend: whoever reaches it may all but what is for its own
// machine, and the backend itself checks that.
import { allow, constant, deny } from "@earendil-works/chord";
import { aiMessages } from "../../ai/messages.ts";
import { messages } from "../../messages.ts";
import type * as Pi from "../../shell/rights.ts";
import { backend } from "../backend.ts";
import { forbidden } from "./objects.ts";

export const isOwner: typeof Pi.isOwner = async () => backend.writes && backend.ownMachine;
export const mayDelete: typeof Pi.mayDelete = async () => backend.writes;
export const checkPiAdmin: typeof Pi.checkPiAdmin = async () => {
	if (backend.writes) return;
	throw forbidden("tile-compile: this page only reads", { message: messages.message("onlyPiAdmin") });
};
// There is no right that could go meanwhile.
export const checkCaller: typeof Pi.checkCaller = async () => checkPiAdmin(undefined as never);
export const asChecked: typeof Pi.asChecked = async (check, act) => {
	await check();
	return act("");
};
export const pageAdmin: typeof Pi.pageAdmin = () => "";
export const asPiAdmin: typeof Pi.asPiAdmin = (ctx, act, more = async () => {}) =>
	asChecked(async () => {
		await checkPiAdmin(ctx);
		await more();
	}, act);

export const callerOfPrincipal = ((principal: unknown) => principal) as typeof Pi.callerOfPrincipal;
export const admitAsker = (() =>
	constant(
		backend.writes ? allow({}) : deny("tile-compile: this page only reads", aiMessages.message("onlyAdmin")),
	)) as unknown as typeof Pi.admitAsker;
export const admitOwner = (() =>
	constant(
		backend.writes && backend.ownMachine
			? allow({})
			: deny("tile-compile: only on the backend's own machine", aiMessages.message("onlyOwner")),
	)) as unknown as typeof Pi.admitOwner;
