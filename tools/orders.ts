// Every kind of order: what it would do, how its job is cancelled, and what is taken from the job once it is over.
import { type Fields, isFields } from "../backend/parse.ts";
import { resultOf as scanOf } from "../backend/scan.ts";
import { calibratedOf, resultIn, saidIn, solvedOf } from "./calls.ts";
import type { Drafting } from "./draft.ts";
import type { OrderKind, Scanned, ToolJob } from "./model.ts";
import { ASTROMETRY } from "./orders-astrometry.ts";
import { PCC } from "./orders-pcc.ts";
import { STACK } from "./orders-stack.ts";

export const ORDERS: Readonly<Record<OrderKind, Drafting>> = { ...ASTROMETRY, ...PCC, ...STACK };

/** Whether what became of a job is still to be learned. */
export const isGoing = ({ state }: ToolJob) => ["running", "sending", "unclear"].includes(state);

const cancelled = (job: string) => ({ path: `/api/jobs/${encodeURIComponent(job)}/cancel`, body: {} });
/** How a job of the kind is cancelled. A solving that began can't be: the backend waits for ASTAP whatever is asked. */
export const CANCELS: Readonly<Partial<Record<OrderKind, (job: string) => { path: string; body: Fields }>>> = {
	install: cancelled,
	catalog: cancelled,
	siril: cancelled,
	pcc: cancelled,
	scan: cancelled,
	stack: (job) => ({ path: "/api/tools/preprocessing/cancel", body: { job_id: job } }),
};

function scannedOf(folder: string, result: Fields): Scanned {
	const { frames, looked, width, height, colorMode, bayer, exposure, gain, temperature, errors, warnings } =
		scanOf(result);
	return {
		...{ folder, frames, looked, width, height, colorMode, bayer, exposure, gain, temperature },
		...{ errors: [...errors], warnings: [...warnings] },
	};
}

/** What the backend told with the end of `job`; `isDone`: it ended well. Without a result that isn't done. */
export function resultOf({ kind, target, mark }: ToolJob, data: Fields, isDone: boolean): Partial<ToolJob> {
	const unreadable: Partial<ToolJob> = isDone ? { state: "unreadable", words: saidIn(data) } : {};
	if (kind === "solve") {
		if (!isDone) return {};
		return isFields(data.result) ? { solved: solvedOf(target, data) } : unreadable;
	}
	if (kind === "scan") {
		const result = resultIn(data);
		return result === undefined ? unreadable : { scanned: scannedOf(target, result) };
	}
	if (kind !== "pcc") return {};
	const calibrated = calibratedOf(target, mark.also, data, isDone);
	return calibrated === null ? unreadable : { calibrated };
}
