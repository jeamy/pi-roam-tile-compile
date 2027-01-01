// The phone's and the tablet's rules without a page: what the table is drawn as, where each step belongs, what comes next.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Monitor } from "../contract.ts";
import { TILE_NAMES } from "../grid/geometry.ts";
import { crumbsOf, usedLately } from "../mobile/crumbs.ts";
import { nextOf, type Situation } from "../mobile/next.ts";
import { type Room, shapeOf } from "../mobile/shape.ts";
import { GROUP_NAMES, groupOf, stepIn, stepsOf } from "../mobile/steps.ts";

describe("what the table is drawn as", () => {
	const room = (width: number, height: number, more: Partial<Room> = {}) =>
		shapeOf({ narrow: width < 768, touch: true, wide: width, high: height, width, height, ...more });

	it("is a phone's also when that lies on its side, and a tablet's beside or as a sheet", () => {
		assert.equal(room(390, 844), "phone");
		assert.equal(room(844, 390), "phone");
		assert.equal(room(768, 1024), "sheet");
		assert.equal(room(1024, 768), "side");
		// Where another list of the page takes its room, what is left is too narrow for two.
		assert.equal(room(724, 720, { narrow: false, wide: 1024 }), "sheet");
	});

	it("is the desktop's for a mouse, however low the window is", () => {
		assert.equal(room(1280, 400, { touch: false }), "desktop");
		assert.equal(room(600, 900, { touch: false }), "phone", "a window as narrow as a phone");
		assert.equal(room(1920, 1080), "desktop", "a large screen that can be touched");
	});
});

describe("the groups", () => {
	it("have each tile once, and open the step used last", () => {
		assert.deepEqual(GROUP_NAMES.flatMap(stepsOf).sort(), [...TILE_NAMES].sort());
		assert.equal(stepIn("run", {}), "monitor");
		assert.equal(stepIn("run", { run: "runs" }), "runs");
		assert.equal(stepIn("run", { run: "lights" }), "monitor", "one of another group");
	});

	it("take what is no tile's to the run it is of", () => {
		assert.deepEqual(
			["table", "start", "bgePreview", "editor"].map((one) => groupOf(one as "start")),
			[undefined, "run", "run", "result"],
		);
	});
});

describe("the way to a folder", () => {
	const names = (path: string, roots: string[]) => crumbsOf(path, roots).map(({ name }) => name);

	it("begins at the innermost folder the backend allows, and leads nowhere else", () => {
		assert.deepEqual(crumbsOf("/made-up/lights/night", ["/made-up", "/other"]), [
			{ name: "made-up", path: "/made-up" },
			{ name: "lights", path: "/made-up/lights" },
			{ name: "night", path: "/made-up/lights/night" },
		]);
		assert.deepEqual(names("/made-up/lights/night", ["/made-up", "/made-up/lights/"]), ["lights", "night"]);
		assert.deepEqual(names("/made-upper", ["/made-up"]), [], "a name that only begins alike");
		assert.deepEqual(names("/made-up", ["/made-up/"]), ["made-up"]);
		assert.deepEqual(names("/a", ["/"]), ["/", "a"]);
		assert.deepEqual(crumbsOf("D:\\x\\y", ["D:\\x"])[1], { name: "y", path: "D:\\x\\y" });
	});

	it("keeps the ones used lately once each", () => {
		assert.deepEqual(usedLately(["/a", "/b"], "/b"), ["/b", "/a"]);
		assert.equal(usedLately(["1", "2", "3", "4", "5", "6"], "7").length, 6);
	});
});

describe("what comes next", () => {
	const run = { id: "night-1", dir: "/made-up/night-1", name: "night-1", status: "completed" };
	const monitor = (state: Monitor["state"], status: string, modified = "2030-01-05T20:00:00Z"): Monitor => ({
		...{ run: { ...run, modified }, state, status, problem: "none", phase: "", reason: "", progress: 0 },
		...{ phases: [], unread: "none", picture: null, report: null },
	});
	const now: Situation = {
		...{ connection: "online", isRead: true, may: "start", input: "/made-up", scan: "done", foundAt: "" },
		...{ edits: 0, isSent: false, monitor: null, ending: null },
	};
	const code = (more: Partial<Situation>) => nextOf({ ...now, ...more })?.code;
	const late = "2030-01-06T20:00:00Z";

	it("follows the work from the lights to the start", () => {
		assert.equal(code({ input: "" }), "noInput");
		assert.equal(code({}), "noScan");
		assert.equal(code({ scan: "running" }), "scanning");
		assert.equal(code({ foundAt: late }), "ready");
		assert.equal(code({ foundAt: late, edits: 2 }), "changes");
	});

	it("is the run while it is computed, and its result until newer lights are read", () => {
		const done = monitor("ended", "completed");
		assert.equal(code({ monitor: monitor("live", "running"), edits: 2 }), "live");
		assert.equal(code({ monitor: done }), "done");
		assert.equal(code({ monitor: done, foundAt: "2030-01-04T20:00:00Z" }), "done");
		assert.equal(code({ monitor: done, foundAt: late }), "ready");
		assert.equal(code({ monitor: monitor("ended", "aborted"), ending: "unseen" }), "failed");
		assert.equal(code({ monitor: monitor("ended", "cancelled"), ending: "stopped" }), "stopped");
	});

	it("never offers a start beside one nobody knows the end of, nor to who may not", () => {
		assert.equal(code({ isSent: true, foundAt: late }), "sent");
		assert.equal(code({ may: "edit", foundAt: late }), undefined);
		assert.equal(code({ may: "read", input: "", edits: 3 }), undefined);
		assert.equal(code({ may: "read", monitor: monitor("ended", "completed"), edits: 3 }), "done");
	});

	it("says nothing before the table is read or while the backend is away", () => {
		assert.equal(code({ isRead: false }), undefined);
		assert.equal(code({ connection: "offline" }), undefined);
	});
});
