// Why frames were left out, in words: the runner's reasons and what the sampling plan says of a predicted position.
import type { FrameGroup } from "../contract.ts";
import type { Words } from "../words.ts";

/** A group's code in words. The runner may give several reasons at once. */
export const reasonWord = (t: Words, code: string): string =>
	code
		.split("+")
		.map((one) => t("frameReason", one))
		.join(", ");

export const lostGroups = (groups: readonly FrameGroup[]): FrameGroup[] => groups.filter(({ used }) => !used);

/** How many frames each reason left out, the most frequent first. */
export function reasonsWords(t: Words, groups: readonly FrameGroup[]): string {
	const lost = lostGroups(groups);
	const of = (code: string) => lost.find((group) => group.code === code)?.count ?? 0;
	// Two ways to one reason: the stars don't confirm the position the runner predicted.
	const [unmeasured, above] = [of("unconfirmed"), of("residualAbove")];
	const lines = lost
		.filter(({ code }) => code !== "unconfirmed" && code !== "residualAbove")
		.map(({ code, count }) => ({ count, words: `${count} ${reasonWord(t, code)}` }));
	if (unmeasured + above > 0) {
		lines.push({ count: unmeasured + above, words: t("notConfirmed", unmeasured + above, unmeasured, above) });
	}
	return lines
		.sort((a, b) => b.count - a.count)
		.map(({ words }) => words)
		.join("; ");
}

/** The first and the last frame left out, counted from 1; undefined when all were used. */
export function lostRange(groups: readonly FrameGroup[]): readonly [number, number] | undefined {
	const lost = lostGroups(groups);
	if (lost.length === 0) return undefined;
	return [Math.min(...lost.map(({ first }) => first)), Math.max(...lost.map(({ last }) => last))];
}
