// The backend's previews over HTTP. It computes them while the answer is waited for, from the run's result files, on a
// picture of at most 1600 pixels; it writes nothing, keeps the last few in memory, and can't be told to stop.

import { BackendFailure } from "../backend/failure.ts";
import { type Limits, MIB, postBytes, runPath } from "../backend/http.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "../backend/parse.ts";
import type { RunRef } from "../contract.ts";
import type { Channel, PreviewKind, Shown } from "./model.ts";
import { bodyOf } from "./params.ts";

// The first one reads files of some hundred MiB.
const PREVIEW: Limits = { ms: 180_000, bytes: 32 * MIB };
const POINTS = 1500;

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

export type Picture = { readonly bytes: Uint8Array; readonly width: number; readonly height: number };
export type Told = Pick<Shown, "applied" | "failure" | "channels" | "points" | "facts">;
const NOTHING_TOLD: Told = { applied: true, failure: "", channels: [], points: [], facts: [] };

type Ask = {
	readonly address: string;
	readonly run: RunRef;
	readonly values: Readonly<Record<string, string>>;
	readonly signal: AbortSignal;
};

const send = async ({ address, run, values, signal }: Ask, kind: PreviewKind, more: Fields = {}) => {
	const call = kind === "bge" ? "bge-preview" : "hme-preview";
	// As a JPEG in the size it is computed in anyway; a backend from before the sizes answers with a PNG.
	const body = { run_dir: run.dir, ...bodyOf(kind, values), edge: 1600, ...more };
	try {
		return await postBytes(address, runPath(run, call), PREVIEW, signal, body);
	} catch (error) {
		// The time of all requests together is up: an answer that didn't come, as with one request's own limit.
		if (signal.aborted) throw new BackendFailure("timeout", "no preview in time");
		throw error;
	}
};

/** The background as the run would take it off: what was measured, then its pictures, which the backend has by then. */
export async function renderBackground(ask: Ask, original: Picture | undefined) {
	const { bytes } = await send(ask, "bge", { view: "diagnostics" });
	const told = measuredOf(jsonOf(bytes));
	const view = async (name: string) => {
		const { bytes, headers } = await send(ask, "bge", { view: name });
		return pictureOf(bytes, aboutOf(headers));
	};
	const after = await view("corrected");
	const model = await view("background");
	return { told, after, model, before: original ?? (await view("original")) };
}

/** The stretched picture. */
export async function renderStretch(ask: Ask): Promise<{ readonly picture: Picture; readonly told: Told }> {
	const { bytes, headers } = await send(ask, "hms");
	let said: unknown;
	try {
		said = JSON.parse(headers.get("X-HMS-Diagnostics") ?? "{}");
	} catch {
		said = {};
	}
	const about = aboutOf(headers);
	if (isFields(about.diagnostics)) said = about.diagnostics;
	return { picture: pictureOf(bytes, about), told: { ...NOTHING_TOLD, facts: factsOf(fieldsAt(said)) } };
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** What the backend tells of a picture it made in a size. */
function aboutOf(headers: Headers): Fields {
	try {
		return fieldsAt(JSON.parse(headers.get("X-Preview") ?? "{}"));
	} catch {
		return {};
	}
}

/** A JPEG, whose size `about` tells, or a PNG, where it stands in the first part. */
export function pictureOf(bytes: Uint8Array, about: Fields = {}): Picture {
	const [width, height] = [numberOf(about.width), numberOf(about.height)];
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && width !== null && height !== null) return { bytes, width, height };
	if (bytes.byteLength < 33 || !PNG.every((byte, at) => bytes[at] === byte)) throw bad("the preview");
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return { bytes, width: view.getUint32(16), height: view.getUint32(20) };
}

function jsonOf(bytes: Uint8Array): Fields {
	let answer: unknown;
	try {
		answer = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		throw bad("the preview's measures");
	}
	if (!isFields(answer) || typeof answer.success !== "boolean") throw bad("the preview's measures");
	return answer;
}

export function measuredOf(answer: Fields): Told {
	const channels = listOf(answer.channels).map((item): Channel => {
		const channel = fieldsAt(item);
		return {
			name: textOf(channel.channel, 20),
			samples: numberOf(channel.samples),
			rms: numberOf(channel.fit_rms),
			rejected: channel.guard_rejected === true ? textOf(channel.guard_reason, 300) || "guard" : "",
			flatBefore: numberOf(channel.flat_pre),
			flatAfter: numberOf(channel.flat_post),
			slopeBefore: numberOf(channel.slope_pre),
			slopeAfter: numberOf(channel.slope_post),
		};
	});
	// The channels are mostly sampled at the same places.
	const points = new Map<string, { x: number; y: number }>();
	for (const item of listOf(answer.sample_points)) {
		const [x, y] = [numberOf(fieldsAt(item).x), numberOf(fieldsAt(item).y)];
		if (x === null || y === null || points.size >= POINTS) continue;
		const point = { x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4 };
		points.set(`${point.x} ${point.y}`, point);
	}
	const failure = textOf(answer.failure_reason, 300);
	return { ...NOTHING_TOLD, applied: answer.success === true, failure, channels, points: [...points.values()] };
}

/** What the stretch tells, by names of this plugin. */
const FACTS: Readonly<Record<string, string>> = {
	profile: "profile",
	profile_source: "profileSource",
	log_d: "logD",
	anchor: "anchor",
	star_pressure: "starPressure",
	black_clip_percent: "blackClip",
	white_clip_percent: "whiteClip",
	params_source: "paramsSource",
	source: "source",
	proxy_scale: "scale",
};
const factsOf = (said: Fields): Told["facts"] =>
	Object.entries(FACTS).flatMap(([name, key]) => {
		const value = said[name];
		return typeof value === "string" || numberOf(value) !== null ? [{ key, value: JSON.stringify(value) }] : [];
	});
