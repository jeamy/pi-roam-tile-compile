// What the server's files share of the previews.

import { TableId } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { bytes, method, nul, obj, str, union } from "../shell/objects.ts";
import { Previews, RenderArgs, Rendered } from "./model.ts";

/** The previews of table `table`: one per table, for everyone at it. Nothing of them is stored. */
export const TablePreview = tileCompilePlugin.local("preview-of-table", {
	version: 1,
	params: { table: TableId },
	members: {
		previews: Previews,
		render: method(RenderArgs, Rendered),
		/** The picture with `key`, null when it is gone. */
		picture: method(obj({ key: str() }), union([bytes(), nul()])),
	},
});
