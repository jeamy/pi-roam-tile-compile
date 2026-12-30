// Why frames were left out, in words: their predicted position and, besides, what the registration had said of them.
import type { FrameGroup, Measures } from "../contract.ts";
import type { Words } from "../words.ts";

const rejectedWord = (t: Words, rejected: string): string =>
	rejected
		.split("+")
		.map((one) => t("rejection", one))
		.join(", ");

/** What became of one frame of `group`. */
export function frameWord(t: Words, { code, rejected }: FrameGroup): string {
	const word = t("frameReason", code);
	return rejected === "" ? word : `${word}; ${t("rejectedBefore", rejectedWord(t, rejected))}`;
}

export const lostGroups = (groups: readonly FrameGroup[]): FrameGroup[] => groups.filter(({ used }) => !used);

const counted = (groups: readonly FrameGroup[]) => groups.reduce((sum, { count }) => sum + count, 0);

/** Why the frames left out were, with how many each, and which of them the registration had rejected before. */
export function reasonsWords(t: Words, groups: readonly FrameGroup[], limit: Measures["limits"]["positionResidual"]) {
	const lost = lostGroups(groups);
	const of = (code: string) => counted(lost.filter((group) => group.code === code));
	const [unmeasured, above, none] = [of("unconfirmed"), of("residualAbove"), of("noTransform")];
	const lines: string[] = [];
	if (unmeasured + above > 0) {
		const most = limit === null ? "" : t("number", limit, 3);
		lines.push(t("notConfirmed", unmeasured + above, unmeasured, above, most));
	}
	if (none > 0) lines.push(`${none} ${t("frameReason", "noTransform")}.`);
	const before = new Map<string, number>();
	for (const { rejected, count } of lost) {
		if (rejected !== "") before.set(rejected, (before.get(rejected) ?? 0) + count);
	}
	if (before.size > 0) {
		const each = [...before].sort(([, a], [, b]) => b - a).map(([code, n]) => `${n} ${rejectedWord(t, code)}`);
		lines.push(t("ofThemRejected", each.join(", ")));
	}
	return lines.join(" ");
}

/** The first and the last frame left out, counted from 1; undefined when all were used. */
export function lostRange(groups: readonly FrameGroup[]): readonly [number, number] | undefined {
	const lost = lostGroups(groups);
	if (lost.length === 0) return undefined;
	return [Math.min(...lost.map(({ first }) => first)), Math.max(...lost.map(({ last }) => last))];
}
