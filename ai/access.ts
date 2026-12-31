// Who may hold the AI's talk: an Admin at the Pi's root who may read the table, live. A role in a place below doesn't
// count, whoever gave it: whoever makes a session is an Admin there. An agent is refused whatever its role.
import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	Pi,
	type PiRoamPrincipal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { type TableId, TableKind } from "../contract.ts";
import { aiMessages } from "./messages.ts";

const NO: Admission<never> = deny(
	"tile-compile: only an Admin of the Pi may use the AI",
	aiMessages.message("onlyAdmin"),
);
const YES: Admission<Record<string, never>> = allow({});

export function admitAsker(
	{ pi, workspace, table }: { readonly pi: WorkspaceId; readonly workspace: WorkspaceId; readonly table: TableId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	if (principal.kind !== "person") return constant(NO);
	const caller = callerOfPrincipal(principal);
	// All three ids are the caller's words: `pi` has to be the Pi's own workspace, of which there is one.
	const { kind } = self.get(WorkspaceKindOf, { workspace: pi });
	return self.derive([kind, givesTo(self, pi, caller), givesTo(self, workspace, caller)], ([kind, atPi, here]) => {
		const root = Object.hasOwn(atPi, pi) ? atPi[pi] : undefined;
		const own = Object.hasOwn(here, table) ? here[table] : undefined;
		// Share is an Admin's, as in `admin.ts`.
		const admin = kind === Pi.name && root?.ticks.includes("share") === true;
		return admin && own?.kind === TableKind.name && own.ticks.includes("read") ? YES : NO;
	});
}
