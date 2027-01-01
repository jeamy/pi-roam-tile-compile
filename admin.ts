// Who may reach the machine itself.
import {
	type Caller,
	type Ctx,
	callerKeyOf,
	forbidden,
	isChordError,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	uuidv7,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

/** Whether the caller is a person who owns the Pi: whoever makes a session or a table is an Admin there, never this. */
export async function isOwner(caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	if (caller.kind !== "person") return false;
	return (await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value;
}

/** Whether the caller may delete a run for good: in a Pi an owner's, like all that can't be taken back. */
export const mayDelete = isOwner;

/**
 * Refuses a caller who isn't an Admin of the Pi itself. A scan, a look through folders, a save, a resume and a stop
 * reach the machine and everyone's runs, so they follow the role at the Pi's root: whoever makes a session is an Admin
 * there, and could take a table along. An agent is refused whatever its role.
 */
export async function checkPiAdmin(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	if (ctx.principal?.kind === "person") {
		try {
			const pi = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
			try {
				// Share is an Admin's.
				if (pi.setRole !== undefined) return;
			} finally {
				pi.release();
			}
		} catch (error) {
			if (!isChordError(error) || error.code !== "forbidden") throw error;
		}
	}
	throw forbidden("tile-compile: only an Admin of the Pi may reach the machine from a table", {
		message: messages.message("onlyPiAdmin"),
	});
}

/** The rights of the callers whose start or stop is under way, asked for again by a name of their own. */
const callers = new Map<string, () => Promise<void>>();

/**
 * Lets `act` have the caller's right asked for again, by the name it is given: an object of the server doesn't see who
 * called, and between a look and what is sent after it the right may go. `more`: what else is asked of the caller.
 */
export const asPiAdmin = <T>(
	ctx: Ctx<PiRoamPrincipal>,
	act: (caller: string) => Promise<T>,
	more: () => Promise<void> = async () => {},
): Promise<T> =>
	asChecked(async () => {
		await checkPiAdmin(ctx);
		await more();
	}, act);

/** As `asPiAdmin`, for a caller `check` lets through. */
export async function asChecked<T>(check: () => Promise<void>, act: (caller: string) => Promise<T>): Promise<T> {
	await check();
	const caller = uuidv7();
	callers.set(caller, check);
	try {
		return await act(caller);
	} finally {
		callers.delete(caller);
	}
}

/**
 * As `asPiAdmin`, for what comes after the call: a name that stands for whoever's page `ctx` is, until `ctx` ends. Their
 * right is asked for anew each time.
 */
export function pageAdmin(ctx: Ctx<PiRoamPrincipal>): string {
	const caller = uuidv7();
	callers.set(caller, () => checkPiAdmin(ctx));
	ctx.abortSignal?.addEventListener("abort", () => callers.delete(caller), { once: true });
	return caller;
}

/** Refuses unless `caller` is still under way and still has the right it came with. */
export async function checkCaller(caller: string): Promise<void> {
	const check = callers.get(caller);
	if (check === undefined) throw forbidden("tile-compile: the caller is gone");
	await check();
}
