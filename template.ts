// The draft kept under a name of its own, as a preset beside the shared config: it is offered with the other presets.
// The shared config and the draft stay as they are.
import { checkConfig, readCurrent, readPresetFolder, writePreset } from "./backend/config.ts";
import { BackendFailure } from "./backend/failure.ts";
import { type Basis, draftText, type StoredDraft } from "./config/draft.ts";
import type { Templated } from "./contract.ts";
import { programChanges, programsOf } from "./programs.ts";

/** A name for a file of its own: no folder, nothing hidden; `.yaml` is added. */
export function templateFile(name: string): string | undefined {
	const plain = name
		.trim()
		.replace(/\.ya?ml$/i, "")
		.trim();
	return /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,80}$/u.test(plain) ? `${plain}.yaml` : undefined;
}

export async function saveTemplate(props: {
	readonly address: string;
	readonly draft: StoredDraft;
	readonly basis: Basis;
	/** The program values an owner let be sent (`programs.ts`). */
	readonly confirmed: Readonly<Record<string, string>>;
	readonly name: string;
	/** Someone said that a preset of this name may be replaced. */
	readonly replace: boolean;
	readonly signal: AbortSignal;
}): Promise<Templated> {
	const { address, draft, basis, confirmed, name, replace, signal } = props;
	const answer = (kind: Templated["kind"], path = "", errors: string[] = []): Templated => ({ kind, path, errors });
	const file = templateFile(name);
	if (file === undefined) return answer("badName");
	const changed = draftText(draft, basis);
	if (!changed.ok) return answer("invalid", "", [changed.path]);
	const yaml = changed.text;
	// As with a save: not even checked while a program in it has nobody's word.
	const programs = programChanges(programsOf(yaml), programsOf(basis.yaml), confirmed);
	if (programs.some((one) => !one.confirmed)) return answer("unconfirmed");
	try {
		const { dir, presets } = await readPresetFolder(address, signal);
		if (dir === "") return answer("failed");
		const there = presets.find((preset) => preset.name.toLowerCase() === file.toLowerCase());
		const path = there?.path ?? `${dir.replace(/\/+$/, "")}/${file}`;
		// The shared config is not a preset, wherever the folder lies.
		if (path === basis.source) return answer("badName");
		if (there !== undefined && !replace) return answer("exists", path);
		const { ok, errors } = await checkConfig(address, yaml, signal);
		if (!ok) return answer("invalid", "", errors);
		const expected = there === undefined ? undefined : (await readCurrent(address, signal, path)).sha;
		await writePreset(address, path, yaml, expected, signal);
		return answer("saved", path);
	} catch (error) {
		if (!(error instanceof BackendFailure)) throw error;
		return answer("failed", "", [error.answer?.words ?? ""].filter(Boolean));
	}
}
