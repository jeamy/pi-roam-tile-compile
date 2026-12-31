// Work of a table's object that has to be seen through although everyone leaves the table.
import { BACKGROUND_CONTEXT, type Ctx, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";

/**
 * Runs what it is given with a reference of the server's own, taken by `keep`, to the object that does the work. Without
 * one the object ends some seconds after the last person left: an answer that comes later could not be noted any more,
 * and as long as it stays out the table doesn't open again.
 */
export const seerOf =
	(runtime: { readonly value: ServerRuntime }, keep: (root: Ctx<PiRoamPrincipal>) => Promise<unknown>) =>
	<T>(act: () => Promise<T>): Promise<T> =>
		runtime.value.host.root(async (root) => {
			await keep(root);
			return act();
		}, BACKGROUND_CONTEXT);

/**
 * Runs `act` while `mark` is in `marks`, by which what goes on here is told from what has to be looked for. Whatever
 * becomes of `act`, the mark goes, and `then` has it looked for: a result that could not be noted is found again.
 */
export async function during<T>(marks: Set<string>, mark: string, act: () => Promise<T>, then: () => void): Promise<T> {
	marks.add(mark);
	try {
		return await act();
	} finally {
		marks.delete(mark);
		then();
	}
}
