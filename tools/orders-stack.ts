// The raw stack: a look at its lights, and the stack itself in a new folder.
import { fieldsAt, textOf } from "../backend/parse.ts";
import { checkStack, lookInto, readRunsFolder, readStackBase } from "./calls.ts";
import { blockedBy, type Drafting, NOTHING, note, obstacle } from "./draft.ts";
import { TYPES } from "./facts.ts";
import type { OrderKind } from "./model.ts";
import { isPlain, joined, nameOf, parentOf } from "./paths.ts";
import { freeName, stackConfig, stackInputs, stackObstacles } from "./stack-params.ts";

const scan: Drafting = async ({ address, form, signal }) => {
	const lights = String(JSON.parse(form.stack.lights_dir ?? '""'));
	if (lights === "") return blockedBy(obstacle("noLights"));
	if (!isPlain(lights)) return blockedBy(obstacle("notPlain", lights));
	const folder = await lookInto(address, lights, signal);
	if (folder.kind !== "listed") return blockedBy(obstacle(folder.kind === "none" ? "missing" : "denied", lights));
	return {
		...NOTHING,
		computes: true,
		notes: [note("scanOnly")],
		path: "/api/tools/preprocessing/scan",
		body: { lights_dir: folder.path },
		// The backend notes the folder as it resolves it.
		mark: { type: TYPES.scan, key: "input_path", value: folder.path },
		target: folder.path,
	};
};

const stack: Drafting = async ({ address, form, signal, stackList, lightsRuns, programs: programsIn }) => {
	const answer = await readStackBase(address, signal);
	const list = await stackList(answer);
	const { config, unused } = stackConfig(fieldsAt(answer.config), list, form.stack);
	// The runner takes ASTAP from here too, wherever the backend's own values have it from.
	const programs = programsIn(JSON.stringify(config));
	const foreign = programs.filter(({ confirmed }) => !confirmed);
	if (foreign.length > 0) {
		return { ...blockedBy(...foreign.map(({ key, value }) => obstacle("program", `${key}: ${value}`))), programs };
	}
	const lights = textOf(config.lights_dir, 4096);
	if (lights === "") return blockedBy(obstacle("noLights"));
	const found = stackObstacles(config).map(({ code, what }) => obstacle(code, what));
	if (found.length > 0) return blockedBy(...found);
	const runs = form.stackRuns || lightsRuns || (await readRunsFolder(address, signal));
	if (runs === "") return blockedBy(obstacle("noRunsFolder"));
	const inputs = stackInputs(config);
	for (const path of [runs, ...inputs]) if (!isPlain(path)) return blockedBy(obstacle("notPlain", path));
	const folder = await lookInto(address, runs, signal);
	if (folder.kind !== "listed") return blockedBy(obstacle(folder.kind === "none" ? "missing" : "denied", runs));
	for (const path of inputs) {
		// The backend looks at the lights alone: a wrong folder of darks would show only once it computes.
		const at = await lookInto(address, parentOf(path), signal);
		if (at.kind === "listed" && at.entries.has(nameOf(path))) continue;
		const own = await lookInto(address, path, signal);
		if (own.kind !== "listed") return blockedBy(obstacle(own.kind === "none" ? "missing" : "denied", path));
	}
	// The backend knows the runner's rules: what would be refused, and what would have no effect.
	const said = await checkStack(address, config, signal);
	const blocking = said.filter((one) => one.blocking);
	if (blocking.length > 0) return blockedBy(...blocking.map(({ words }) => obstacle("refused", "", words)));
	// Named here and not by the backend: so it can be shown before, and is a new folder in any case.
	const id = freeName(form.stackName, new Date(), new Set(folder.entries.keys()));
	return {
		...NOTHING,
		folder: joined(runs, id),
		computes: true,
		programs,
		notes: [
			note("newFolder"),
			...(unused.length === 0 ? [] : [note("unused", unused.join(", "))]),
			...said.map(({ words }) => note("checked", words)),
		],
		path: "/api/tools/preprocessing/run",
		body: { config, lights_dir: lights, runs_dir: runs, run_id: id },
		mark: { type: TYPES.stack, key: "run_id", value: id },
		target: joined(runs, id),
	};
};

export const STACK = { scan, stack } satisfies Partial<Record<OrderKind, Drafting>>;
