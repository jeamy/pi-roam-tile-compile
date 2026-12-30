// The evaluation of a run: which frames were used and why the others weren't, the checks with their limits, what a phase
// told as it ended, and the curves drawn. All of it from invented files, without a backend.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { framesOf } from "../backend/frames.ts";
import { condense } from "../backend/measures.ts";
import { outcomesOf } from "../backend/outcomes.ts";
import { inputOf, tookOf } from "../backend/run-start.ts";
import {
	atCeiling,
	beyondLimit,
	type Check,
	type CheckId,
	checksOf,
	type Defaults,
	FWHM_CEILING,
	FWHM_UNSURE,
	LIMITS,
	NO_DEFAULTS,
} from "../checks.ts";
import type { Measures, Phase } from "../contract.ts";
import { lineOf, rangeOf, stretchesOf } from "../tiles/course.ts";
import { lostRange } from "../tiles/reasons.ts";
import { finishedRun } from "./fake-backend.ts";
import { CLOUDS, framesFiles, type Night } from "./fake-frames.ts";

/** What the plugin makes of an invented night's frames. */
function frames(night: Night) {
	const files = framesFiles(night);
	return framesOf({
		metrics: files["artifacts/global_metrics.json"],
		registration: files["artifacts/global_registration.json"],
		sampling: files["artifacts/registration_sampling.json"],
		weights: files["artifacts/source_quality_plan.json"],
	})!;
}

describe("the frames of a run", () => {
	it("are used as the sampling plan says, those left out for their position, the registration's rejection beside it", () => {
		const { stats, values } = frames(CLOUDS);
		assert.deepEqual([stats?.used, stats?.total], [32, 40]);
		assert.deepEqual(stats?.groups, [
			{ code: "used", rejected: "", used: true, count: 31, first: 1, last: 40 },
			{ code: "unconfirmed", rejected: "low_cc", used: false, count: 1, first: 21, last: 21 },
			{
				code: "unconfirmed",
				rejected: "disconnected_temporal_component",
				used: false,
				count: 1,
				first: 22,
				last: 22,
			},
			{ code: "residualAbove", rejected: "", used: false, count: 1, first: 23, last: 23 },
			{ code: "unconfirmed", rejected: "", used: false, count: 5, first: 24, last: 30 },
			// Rejected by the registration, yet used: that alone leaves no frame out.
			{ code: "usedPredicted", rejected: "low_cc", used: true, count: 1, first: 25, last: 25 },
		]);
		assert.equal(values.groups[values.group[24]!]?.code, "usedPredicted");
		assert.deepEqual(lostRange(stats.groups), [21, 30]);
		assert.deepEqual(stats.fwhm, { used: 4.1, lost: 9 });
	});

	it("have nobody to call left out when all were used", () => {
		const { stats } = frames({ frames: 12 });
		assert.deepEqual([stats?.used, stats?.total, stats?.groups.length], [12, 12, 1]);
		assert.equal(stats?.fwhm.lost, null);
		assert.equal(lostRange(stats!.groups), undefined);
	});

	it("keep what is missing apart from 0, and what was found none from what is missing", () => {
		const metrics = {
			metrics: [
				{ fwhm: 0, star_count: 0 },
				{ fwhm: 3, background: -0.5, star_count: 9 },
			],
		};
		const { values, stats } = framesOf({ metrics })!;
		assert.equal(stats, null, "used or not isn't known without the sampling plan");
		assert.deepEqual(values.fwhm, [null, 3]);
		assert.deepEqual(values.stars, [0, 9]);
		assert.deepEqual(values.background, [null, -0.5]);
		assert.deepEqual(values.correlation, [null, null]);
		assert.equal(framesOf({ metrics: {}, sampling: {} }), undefined);
	});

	it("have the weight they go into the picture with, by their id, and never the reference score in its place", () => {
		const night: Night = { frames: 4, weight: (at) => at / 10 };
		assert.deepEqual(frames(night).values.weight, [0, 0.1, 0.2, 0.3]);
		const files = framesFiles(night);
		const [metrics, sampling] = [
			files["artifacts/global_metrics.json"],
			files["artifacts/registration_sampling.json"],
		];
		assert.deepEqual(framesOf({ metrics, sampling })?.values.weight, [null, null, null, null]);
		const weights = { quality_plan: { frames: [{ frame_id: "made-up:2", g_eff: 0.7 }] } };
		assert.deepEqual(framesOf({ metrics, sampling, weights })?.values.weight, [null, null, 0.7, null]);
	});

	it("aren't matched with a file that tells of another number of them", () => {
		const files = framesFiles({ frames: 10 });
		const metrics = { metrics: [{ fwhm: 3 }] };
		const { values, stats } = framesOf({ metrics, sampling: files["artifacts/registration_sampling.json"] })!;
		assert.deepEqual(values.fwhm, new Array(10).fill(null));
		assert.deepEqual([stats?.used, stats?.blurred], [10, null]);
	});

	it("name a frame without a usable transform as such", () => {
		const sampling = { frames: [{ valid: false, model_predicted: false, residual_applicable: true }] };
		assert.equal(framesOf({ sampling })?.stats?.groups[0]?.code, "noTransform");
	});
});

const phase = (status: string, name = "PCC"): Phase => ({ name, status, progress: 1, seconds: 1 });

/** The measures of an invented run over `night`, `other` in the place of the usual ones. */
function measuresOf(night: Night, other: Partial<Measures> = {}): Measures {
	const run = finishedRun("night-1", { night });
	const file = (name: string) => run.files[`artifacts/${name}.json`];
	const { frames: _, ...condensed } = condense(
		{
			metrics: file("global_metrics"),
			registration: file("global_registration"),
			sampling: file("registration_sampling"),
			drizzle: file("forward_drizzle"),
			config: file("effective_config"),
			weights: file("source_quality_plan"),
		},
		run.events,
	);
	const rest = { run: { id: run.id, dir: run.dir }, readAt: "", afterEnd: true, missing: [], unreadable: [] };
	return { ...rest, ...condensed, ...other };
}

const DEFAULTS: Defaults = { pccStars: 10, pccResidual: 0.35 };
const checked = (measures: Measures, phases: Phase[] = [phase("ok")], defaults = DEFAULTS) => {
	const checks = checksOf({ measures, phases, defaults });
	return Object.fromEntries(checks.map((check) => [check.id, check])) as Record<CheckId, Check>;
};

describe("the checks", () => {
	const lostOf = (frames: number, lost: number) =>
		checked(measuresOf({ frames, lost: (at) => (at < lost ? "unmeasured" : undefined) })).lost;

	it("hold the frames left out against the plugin's limit, with value, limit and files", () => {
		assert.equal(LIMITS.lostShare, 0.1);
		const lost = lostOf(40, 5);
		assert.equal(lost.level, "check");
		assert.deepEqual(lost.held[0], {
			name: "lostShare",
			value: 0.125,
			unit: "percent",
			limit: LIMITS.lostShare,
			side: "atMost",
			from: "plugin",
			beyond: true,
		});
		assert.ok(lost.sources.includes("registration_sampling.json"));
		assert.equal(lostOf(40, 4).level, "ok", "at the limit is within it");
		assert.equal(lostOf(30, 0).level, "ok");
	});

	it("hold the colour calibration against the backend's defaults, whatever the run's config allows", () => {
		const measures = measuresOf({ frames: 30 }, { pccStars: 8, pccResidual: 0.08 });
		assert.deepEqual([measures.limits.pccStars, measures.limits.pccResidual], [3, 0.9]);
		const { pcc } = checked(measures);
		assert.equal(pcc.level, "check");
		assert.deepEqual(
			pcc.held.map(({ name, limit, from, beyond }) => [name, limit, from, beyond]),
			[
				["pccStars", 10, "default", true],
				["pccResidual", 0.35, "default", false],
			],
		);
		assert.equal(checked({ ...measures, pccStars: 10 }).pcc.level, "ok");
		assert.equal(checked({ ...measures, pccStars: 10, pccResidual: 0.36 }).pcc.level, "check");
		assert.equal(checked({ ...measures, pccStars: null, pccResidual: null }).pcc.level, "none");
		// How many stars the sigma clip left in the residual says nothing of the fit, and stands in for nothing.
		assert.equal(checked({ ...measures, pccStars: 16, pccClipped: 8 }).pcc.level, "ok");
		const unknown = checked({ ...measures, pccStars: null, pccClipped: 8 }).pcc;
		assert.deepEqual(
			unknown.held.map(({ name }) => name),
			["pccResidual"],
		);
	});

	it("have the values without a verdict when the backend's defaults can't be read", () => {
		const { pcc } = checked(measuresOf({ frames: 30 }, { pccStars: 2 }), [phase("ok")], NO_DEFAULTS);
		assert.equal(pcc.level, "none");
		assert.deepEqual(
			pcc.held.map(({ value, limit }) => [value, limit]),
			[
				[2, null],
				[0.05, null],
			],
		);
	});

	it("take the candidate's limit from the run, and ask for a look where the choice doesn't follow it", () => {
		const measures = measuresOf({ frames: 30 });
		const { candidate } = checked(measures);
		assert.deepEqual([candidate.level, candidate.held[0]?.limit, candidate.held[0]?.from], ["ok", 0.95, "config"]);
		const levelOf = (selected: string | null, multiband: number | null) => {
			const candidates = measures.candidates.map((one) =>
				one.name === "drizzle_multiband" ? { ...one, fwhm: multiband } : one,
			);
			return checked({ ...measures, selected, candidates }).candidate.level;
		};
		assert.equal(levelOf("drizzle_multiband", 2.5), "ok");
		assert.equal(levelOf("drizzle_raw", 2.5), "check");
		assert.equal(levelOf("drizzle_multiband", 3.2), "check");
		assert.equal(levelOf("drizzle_uniform", 3.2), "check");
		assert.equal(levelOf("drizzle_raw", null), "none");
		assert.equal(levelOf(null, 3.2), "none");
	});

	it("read the candidate's limit from the reason when the run kept no config", () => {
		const drizzle = { selection_reason: "multiband not promoted -> raw: invented value below 0.9x raw" };
		assert.equal(condense({ drizzle }, []).limits.fwhmRatio, 0.9);
		assert.equal(condense({}, []).limits.fwhmRatio, null);
	});

	it("weigh the frames blurred beside the run's own median, and none when a weight is missing", () => {
		const blurry: Night = { frames: 100, fwhm: (at) => (at < 4 ? 6.1 : 4), weight: (at) => (at < 4 ? 0.1 : 1) };
		const { blurred } = checked(measuresOf(blurry));
		assert.deepEqual(measuresOf(blurry).frameStats?.blurred?.limit, 6);
		assert.equal(measuresOf(blurry).frameStats?.blurred?.frames, 4);
		assert.equal(blurred.level, "ok");
		assert.equal(blurred.held[0]?.value.toFixed(4), "0.0041");
		assert.equal(blurred.sources[0], "source_quality_plan.json");
		assert.equal(checked(measuresOf({ ...blurry, weight: () => 1 })).blurred.level, "check");
		const unweighed = measuresOf({ ...blurry, weight: () => Number.NaN });
		assert.deepEqual(unweighed.frameStats?.blurred, { limit: 6, frames: 4, share: null });
		assert.equal(checked(unweighed).blurred.level, "none");
	});

	it("say that a median at the ceiling of the measurement is no star width, and call no frame blurred by it", () => {
		assert.equal(FWHM_CEILING.toFixed(2), "14.26");
		assert.deepEqual([13.5, 13.6, 14.3, null].map(atCeiling), [false, true, true, false]);
		const wide = measuresOf({ frames: 30, fwhm: () => 14.2 });
		assert.equal(wide.frameStats?.blurred, null);
		const { fwhm, blurred } = checked(wide);
		assert.deepEqual([fwhm.level, fwhm.held[0]?.value, blurred.level], ["check", 14.2, "none"]);
		const usual = checksOf({ measures: measuresOf({ frames: 30 }), phases: [], defaults: DEFAULTS });
		assert.ok(
			usual.every(({ id }) => id !== "fwhm"),
			"no check of its own where the median is a width",
		);
	});

	it("call no frame blurred in a run whose stars are wide throughout, nor one at the limit itself", () => {
		const count = (night: Night) => measuresOf(night).frameStats?.blurred?.frames;
		assert.equal(count({ frames: 50, fwhm: (at) => 9 + (at % 3) }), 0);
		assert.equal(count({ frames: 9, fwhm: (at) => (at === 0 ? 6 : 4) }), 0);
	});

	it("call a frame at the ceiling blurred where 1.5 times the median lies above it", () => {
		const wide = measuresOf({ frames: 20, fwhm: (at) => (at < 15 ? 10 : 14.2) });
		assert.deepEqual(wide.frameStats?.blurred, { limit: FWHM_UNSURE, frames: 5, share: 0.25 });
		assert.equal(checked(wide).blurred.level, "check");
		const { blurred } = measuresOf({ frames: 20, fwhm: (at) => (at < 15 ? 9 : 14.2) }).frameStats!;
		assert.deepEqual([blurred?.limit, blurred?.frames], [13.5, 5], "below it the median's multiple holds");
	});

	it("count the phases that ended badly, and say nothing of a run whose phases are still to come", () => {
		const measures = measuresOf({ frames: 3 });
		const levelOf = (...states: string[]) =>
			checked(
				measures,
				states.map((one) => phase(one)),
			).phases.level;
		assert.equal(levelOf("ok", "skipped"), "ok");
		assert.equal(levelOf("ok", "running", "pending"), "none");
		assert.equal(levelOf("ok", "error", "pending"), "check");
		assert.equal(levelOf("ok", "aborted", "pending"), "check");
		assert.equal(levelOf(), "none");
	});

	it("don't count the phase a proven stop broke off, but every error, also of a stopped run", () => {
		const of = (stopped: boolean, ...states: string[]) => {
			const phases = states.map((one, at) => phase(one, `P${at}`));
			const checks = checksOf({ measures: measuresOf({ frames: 3 }), phases, defaults: DEFAULTS, stopped });
			const { level, held } = checks.find(({ id }) => id === "phases")!;
			return [level, held[0]?.name, held[0]?.value];
		};
		assert.deepEqual(of(true, "ok", "aborted", "pending"), ["ok", "erredPhases", 0]);
		assert.deepEqual(of(true, "error", "aborted", "pending"), ["check", "erredPhases", 1]);
		assert.deepEqual(of(false, "ok", "aborted", "pending"), ["check", "failedPhases", 1]);
	});

	it("are all not applicable while a run has no file yet, none of them a 0", () => {
		const { frames: _, ...condensed } = condense({}, []);
		const measures = {
			run: { id: "a", dir: "/a" },
			readAt: "",
			afterEnd: true,
			missing: [],
			unreadable: [],
			...condensed,
		};
		const checks = checksOf({ measures, phases: [], defaults: DEFAULTS });
		assert.deepEqual(new Set(checks.map(({ level }) => level)), new Set(["none"]));
		assert.ok(checks.every(({ held }) => held.length === 0));
		assert.equal(beyondLimit(checks), 0);
	});
});

describe("what a phase tells as it ends", () => {
	const end = (phase_name: string, more: object = {}) => ({ type: "phase_end", phase_name, status: "ok", ...more });

	it("is its figures in a fixed order, a missing one left out", () => {
		const outcomes = outcomesOf([
			end("SCAN_INPUT", {
				image_height: 100,
				image_width: 200,
				calibration: { steps: { dark: { enabled: true }, flat: { enabled: false } } },
			}),
			end("PCC", { stars_used: 8, residual_rms: 0.0801234567 }),
		]);
		assert.deepEqual(outcomes[0]?.facts, [
			{ key: "size", values: [200, 100] },
			{ key: "calibration", values: ["dark"] },
		]);
		assert.deepEqual(outcomes[1]?.facts, [
			{ key: "clippedStars", values: [8] },
			{ key: "residual", values: [0.0801235] },
		]);
	});

	it("keeps every digit of a count", () => {
		const [outcome] = outcomesOf([end("SAMPLING_GEOMETRY", { analysis_pixels: 12345678 })]);
		assert.deepEqual(outcome?.facts, [{ key: "analysisPixels", values: [12345678] }]);
	});

	it("is shown of an unknown phase as it is, without hashes, paths and the run's name", () => {
		const event = end("POLISHING", {
			rounds: 3,
			gentle: true,
			plan_hash: "abc",
			file: "/made-up/x",
			run_id: "r",
			list: [1],
		});
		assert.deepEqual(outcomesOf([event])[0]?.facts, [
			{ key: "rounds", values: [3] },
			{ key: "gentle", values: [true] },
		]);
	});

	it("is its last end's, with the runner's words for an error, and gone once it begins again", () => {
		const events = [end("BGE"), end("BGE", { status: "error", error: "an invented reason" })];
		assert.deepEqual(outcomesOf(events), [{ phase: "BGE", status: "error", text: "an invented reason", facts: [] }]);
		assert.deepEqual(outcomesOf([...events, { type: "phase_start", phase_name: "BGE" }]), []);
	});
});

it("reads the lights' folder from the run's start, whatever its last slash", () => {
	assert.equal(inputOf([{ type: "run_start", input_dir: "/made-up/lights/" }]), "/made-up/lights");
	assert.equal(inputOf([{ type: "run_start", input_dir: "/" }]), "/");
	assert.equal(inputOf([{ type: "phase_start" }]), "");
});

it("times a run from its start to its end, and none that goes on or was resumed", () => {
	const at = (type: string, minute: number, more: object = {}) => ({
		type,
		ts: new Date(Date.UTC(2030, 0, 5, 20, minute)).toISOString(),
		...more,
	});
	const [start, end] = [at("run_start", 0), at("run_end", 10)];
	assert.equal(tookOf([start, end]), 600);
	assert.equal(tookOf([start]), null);
	assert.equal(tookOf([start, end, at("phase_start", 40), at("run_end", 45, { resume_from: "PCC" })]), null);
	assert.equal(tookOf([start, at("run_end", 45, { resume_from: "PCC" })]), null, "its first part broke off");
	assert.equal(tookOf([end]), null, "its start is no longer in the log's end");
});

describe("a curve over all frames", () => {
	it("goes through every frame of a short run, broken where nothing was measured", () => {
		const range = rangeOf([1, null, 2, 2])!;
		assert.deepEqual(range, { low: 0, high: 2, cut: false });
		assert.equal(lineOf([1, null, 2, 2], range, 400, 10), "M50.0 5.0h0.01M250.0 0.0h0.01L350.0 0.0");
		assert.equal(rangeOf([null]), null);
	});

	it("keeps the one frame that stands out among 5000, in a line of bounded length", () => {
		const values = Array.from({ length: 5000 }, (_, at) => (at === 3210 ? 4 : 3));
		const line = lineOf(values, rangeOf(values)!, 1000, 100);
		assert.ok(line.includes(`${((3210.5 / 5000) * 1000).toFixed(1)} 0.0`));
		assert.ok(line.match(/[ML]/g)!.length <= 1200);
	});

	it("cuts off a few values far above all others, and says so", () => {
		const values = Array.from({ length: 200 }, (_, at) => (at === 7 ? 90 : 4));
		assert.deepEqual(rangeOf(values), { low: 0, high: 6, cut: true });
	});

	it("marks neighbouring frames as one stretch", () => {
		assert.deepEqual(
			stretchesOf(8, (at) => [1, 2, 3, 6].includes(at)),
			[
				[1, 3],
				[6, 6],
			],
		);
	});
});

it("condenses 5000 frames into some hundred KB at most, each still there", () => {
	const night = { frames: 5000, lost: (at: number) => (at % 9 === 0 ? ("unmeasured" as const) : undefined) };
	const { values } = frames({ ...night, fwhm: (at) => 3 + Math.sin(at), weight: (at) => 1 + Math.cos(at) });
	assert.equal(values.fwhm.length, 5000);
	assert.equal(values.fwhm[4321], Number((3 + Math.sin(4321)).toPrecision(5)));
	assert.ok(JSON.stringify(values).length < 250_000, String(JSON.stringify(values).length));
});
