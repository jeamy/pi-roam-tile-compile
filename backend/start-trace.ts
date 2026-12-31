// What became of a start whose answer was lost.
import { readJobs } from "./launch.ts";
import { fieldsAt, listOf, textOf } from "./parse.ts";
import { Traces } from "./traces.ts";

/** The job of the start of run `id` at `address`, `""` without one: the id is ours alone, so no time is compared. */
export async function findStart(
	{ id, address }: { readonly id: string; readonly address: string },
	signal: AbortSignal,
): Promise<string> {
	const asked = await new Traces(address).asked(signal);
	const event = asked.findLast(({ kind, run }) => (kind === "start" || kind === "queue") && run === id);
	if (event !== undefined && event.job !== "") return event.job;
	const job = (await readJobs(address, signal)).findLast((job) => {
		const data = fieldsAt(job.data);
		if (job.type === "run_queue") return listOf(data.queue).some((item) => fieldsAt(item).run_id === id);
		return job.type === "run" && (data.run_id === id || job.run_id === id);
	});
	return textOf(job?.job_id, 200);
}
