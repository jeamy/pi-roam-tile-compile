// From where on a change counts when a run is resumed, and what a resume runs and replaces.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ENTRIES,
	type Entry,
	effectOf,
	inputsOf,
	latestEntry,
	RULES,
	replacedFrom,
	rerunFrom,
	type Values,
} from "../config/resume.ts";

const values =
	(changes: Record<string, [before: string, after: string]> = {}): Values =>
	(path) => ({ before: changes[path]?.[0], after: changes[path]?.[1] });
const from = (path: string, changes?: Record<string, [string, string]>) => {
	const effect = effectOf(path, values(changes));
	return "from" in effect ? effect.from : effect.useless;
};

describe("a change", () => {
	const TABLE: [path: string, from: Entry | "noEffect" | "notAllowed"][] = [
		["hypermetric_stretch.target_bg", "HYPERMETRIC_STRETCH"],
		["hypermetric_stretch.local_contrast.enabled", "HYPERMETRIC_STRETCH"],
		["annotation.faint_stars", "HYPERMETRIC_STRETCH"],
		["hypermetric_stretch.require_successful_pcc", "PCC"],
		["pcc.k_max", "PCC"],
		["hypermetric_stretch.params_from_pre_denoise", "BGE"],
		["chroma_denoise.excess_from_pre_denoise", "BGE"],
		["luma_denoise.enabled", "BGE"],
		["bge.method", "BGE"],
		["bge.fit.rbf_lambda", "BGE"],
		["astrometry.search_radius", "ASTROMETRY"],
		["global_metrics.weights.fwhm", "GLOBAL_QUALITY"],
		["global_metrics.clamp", "GLOBAL_QUALITY"],
		["runtime_limits.hard_abort_hours", "HYPERMETRIC_STRETCH"],
		["runtime_limits.parallel_workers", "BGE"],
		["runtime_limits.acceleration_backend", "FORWARD_DRIZZLE"],
		// Accepted by the runner, and without any effect: their results are reused.
		["registration.reject_cc_min_abs", "noEffect"],
		["calibration.dark_scale", "noEffect"],
		["normalization.mode", "noEffect"],
		["stacking.static_defect_map.enabled", "noEffect"],
		["dithering.enabled", "noEffect"],
		["output.write_registered_frames", "noEffect"],
		["data.color_mode", "noEffect"],
		["linearity.enabled", "noEffect"],
		["global_metrics.a_later_one", "noEffect"],
		["runtime_limits.a_later_one", "noEffect"],
		["a_later_section.key", "noEffect"],
		["reconstruction.drizzle.pixfrac", "notAllowed"],
		["reconstruction.diagnostics.level", "notAllowed"],
	];
	for (const [path, expected] of TABLE) it(`at ${path} counts: ${expected}`, () => assert.equal(from(path), expected));

	it("that turns the stretch off counts from PCC on: the stretch itself can't be entered then", () => {
		const path = "hypermetric_stretch.enabled";
		assert.equal(from(path, { [path]: ["false", "true"] }), "HYPERMETRIC_STRETCH");
		assert.equal(from(path, { [path]: ["true", "false"] }), "PCC");
	});

	it("of the chroma denoising counts from where it is and was applied", () => {
		const stage = (before: string, after: string) =>
			from("chroma_denoise.blend.amount", { "chroma_denoise.apply_stage": [`"${before}"`, `"${after}"`] });
		assert.equal(stage("post_pcc", "post_pcc"), "PCC");
		assert.equal(stage("post_stack_linear", "post_pcc"), "BGE");
		assert.equal(stage("post_pcc", "post_stack_linear"), "BGE");
		assert.equal(from("chroma_denoise.blend.amount"), "BGE", "not known where");
	});

	it("that switches the chroma denoising on starts at the background, where the luma pass runs unremembered", () => {
		const on = (more: Record<string, [string, string]> = {}) =>
			from("chroma_denoise.enabled", {
				"chroma_denoise.enabled": ["false", "true"],
				"chroma_denoise.apply_stage": ['"post_pcc"', '"post_pcc"'],
				"luma_denoise.enabled": ["true", "true"],
				...more,
			});
		assert.equal(on(), "BGE");
		assert.equal(on({ "luma_denoise.enabled": ["false", "false"] }), "PCC");
		assert.equal(on({ "chroma_denoise.excess_from_pre_denoise": ["false", "false"] }), "PCC");
		assert.equal(on({ "hypermetric_stretch.params_from_pre_denoise": ["true", "true"] }), "PCC", "kept already");
		assert.equal(on({ "chroma_denoise.enabled": ["true", "true"] }), "PCC", "was on");
	});

	it("is only ever let in where the backend lets its section in", () => {
		// `pi_resume_scope.cpp`, as far as the rules name sections.
		const late = ["hypermetric_stretch", "annotation", "runtime_limits"];
		const allowed: Record<Entry, string[]> = {
			HYPERMETRIC_STRETCH: late,
			PCC: [...late, "pcc", "chroma_denoise"],
			BGE: [...late, "pcc", "chroma_denoise", "luma_denoise", "bge"],
			ASTROMETRY: [...late, "pcc", "chroma_denoise", "luma_denoise", "bge", "astrometry"],
			FORWARD_DRIZZLE: [...late, "pcc", "chroma_denoise", "luma_denoise", "bge", "astrometry"],
			GLOBAL_QUALITY: [...late, "pcc", "chroma_denoise", "luma_denoise", "bge", "astrometry", "global_metrics"],
		};
		for (const { path } of RULES) {
			const entry = from(path.replace(".*", ".key")) as Entry;
			for (const earlier of ENTRIES.slice(0, ENTRIES.indexOf(entry) + 1)) {
				const section = path.split(".")[0]!;
				// The drizzle doesn't weigh the frames anew, so it alone refuses those.
				if (section === "global_metrics" && earlier !== "GLOBAL_QUALITY") continue;
				assert.ok(allowed[earlier].includes(section), `${path} at ${earlier}`);
			}
		}
	});
});

describe("an entry", () => {
	it("is the latest from which on all changes count", () => {
		const effects = (...paths: string[]) => paths.map((path) => effectOf(path, values()));
		assert.equal(latestEntry(effects("hypermetric_stretch.target_bg", "pcc.k_max")), "PCC");
		assert.equal(latestEntry(effects("pcc.k_max", "bge.method", "registration.star_topk")), "BGE");
		assert.equal(latestEntry(effects("hypermetric_stretch.mode", "global_metrics.clamp")), "GLOBAL_QUALITY");
		assert.equal(latestEntry(effects("registration.star_topk")), undefined);
	});

	it("runs its own phase and all after it", () => {
		assert.deepEqual(rerunFrom("PCC"), ["PCC", "HYPERMETRIC_STRETCH"]);
		assert.deepEqual(rerunFrom("FORWARD_DRIZZLE").slice(0, 3), ["FORWARD_DRIZZLE", "MULTIBAND", "STACKING"]);
		assert.equal(rerunFrom("GLOBAL_QUALITY").length, 8);
	});

	it("replaces what its phases write, and leaves what earlier ones wrote", () => {
		const files = [
			...["config.yaml", "artifacts/global_metrics.json", "artifacts/source_quality_plan.json"],
			...["outputs/reconstructed_R.fit", "outputs/stacked_rgb.fits", "artifacts/forward_drizzle_v2/a/b.json"],
			...["outputs/stacked_rgb_bge.fits", "artifacts/bge.json", "outputs/stacked_rgb_pcc.fits"],
			...["outputs/my_result.fits", "outputs/hms_R.fit", "outputs/calibrated/cal_1.fit"],
		];
		const replaced = (entry: Entry) => replacedFrom(entry, files, ["my_result.fits"]);
		assert.deepEqual(replaced("HYPERMETRIC_STRETCH"), ["outputs/my_result.fits", "outputs/hms_R.fit"]);
		assert.deepEqual(replaced("PCC")[0], "outputs/stacked_rgb_pcc.fits");
		assert.ok(replaced("BGE").includes("artifacts/bge.json"));
		assert.ok(!replaced("BGE").includes("outputs/stacked_rgb.fits"));
		assert.deepEqual(replaced("GLOBAL_QUALITY"), files.slice(2, -1));
	});

	it("names the state files, the masks and, without a background phase, what the luma pass writes", () => {
		const files = [
			...["artifacts/downstream_state.json", "artifacts/forward_drizzle_checkpoint.json"],
			...["artifacts/protection_mask_luma_post_stack_linear.fits", "artifacts/protection_mask_chroma_post_pcc.fits"],
			...["artifacts/luma_denoise.json", "outputs/post_stack_denoise_delta_R.fit"],
		];
		assert.deepEqual(replacedFrom("HYPERMETRIC_STRETCH", files, []), files.slice(0, 2));
		assert.deepEqual(replacedFrom("PCC", files, []), [...files.slice(0, 2), files[3]]);
		assert.deepEqual(replacedFrom("PCC", files, [], { withoutBge: true }), files);
		assert.deepEqual(replacedFrom("BGE", files, []), files);
	});

	it("leaves the stretch out of a resume while it is off", () => {
		const files = [
			"outputs/hms_R.fit",
			"outputs/my.fits",
			"artifacts/annotation.json",
			"outputs/stacked_rgb_pcc.fits",
		];
		assert.deepEqual(rerunFrom("PCC", { stretchOff: true }), ["PCC"]);
		assert.deepEqual(replacedFrom("PCC", files, ["my.fits"], { stretchOff: true }), ["outputs/stacked_rgb_pcc.fits"]);
	});

	it("needs the files the phase before it wrote", () => {
		assert.deepEqual(inputsOf("GLOBAL_QUALITY"), []);
		assert.equal(inputsOf("BGE").length, 1);
		assert.deepEqual(inputsOf("HYPERMETRIC_STRETCH")[1], ["outputs/stacked_rgb_pcc.fits"]);
	});
});
