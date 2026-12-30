// The plugin as a Pi has it: its files and its own dependencies, without Pi Roam's package. In the repository itself Pi
// Roam lies in the plugin's `node_modules`, and a test server there refuses the built-in plugins' contracts it imports.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY = fileURLToPath(new URL("../../", import.meta.url));
const LEFT_OUT = new Set(["node_modules", "test", ".git"]);

/** A copy of the plugin in a new folder, removed as the process ends. */
export function installed(): string {
	const parent = mkdtempSync(join(tmpdir(), "tile-compile-test-"));
	process.on("exit", () => rmSync(parent, { recursive: true, force: true }));
	const copy = join(parent, basename(REPOSITORY));
	for (const name of readdirSync(REPOSITORY)) {
		if (!LEFT_OUT.has(name)) cpSync(join(REPOSITORY, name), join(copy, name), { recursive: true });
	}
	const { dependencies } = JSON.parse(readFileSync(join(REPOSITORY, "package.json"), "utf8")) as {
		readonly dependencies: Readonly<Record<string, string>>;
	};
	for (const name of Object.keys(dependencies)) {
		cpSync(join(REPOSITORY, "node_modules", name), join(copy, "node_modules", name), { recursive: true });
	}
	return copy;
}
