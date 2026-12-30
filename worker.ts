// What an agent can do with a table so far: make one. It is a person's to look at; reading runs comes later.
import { defineFacet, obj, opt, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { TableId, TableKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, TableKind, {
		description:
			"Tile Compile: a table that shows people the runs, measurements and results of the tile_compile backend. It only reads.",
		tools: ({ here }) => [make(here)],
	});
});

function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description: `Makes a Tile Compile table in your session, or in a place (${WORKSPACE_FROM}). Answers \`{ table }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ table: TableId }),
		execute: async ({ workspace, name }, _api, context) =>
			answered({
				table: await chord((ctx) => makeAsAgents(here, workspace, TableKind, { name, input: {} }, ctx), context),
			}),
	});
}
