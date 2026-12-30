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
			"Tile Compile: a table over the tile_compile backend for people: lights and their scan, the config draft and its save, runs, measurements and results. It starts and stops no run. Agents can only make one so far.",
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
