// The seam, for how the backend is asked: by the page itself. What has an effect there goes as an order with a number
// of its own, so the same order can be sent again until there is an answer, and is carried out once
// (`docs/api/v4_state_orders_de.md` of tile_compile).
import { type Fields, fieldsAt, isFields, textOf } from "../../backend/parse.ts";
import type * as Pi from "../../shell/http.ts";
import { sleep } from "../../sleep.ts";
import { backend } from "../backend.ts";
import { webMessages } from "../messages.ts";
import { placed } from "../place.ts";
import { uuidv7 } from "./objects.ts";

/** What has an effect worth a number. All else only looks, or is safe by the session's own revision. */
const ORDERS = [
	/^\/api\/runs\/start$/,
	/^\/api\/runs\/[^/]+\/(?:resume|stop|delete|stats)$/,
	/^\/api\/jobs\/[^/]+\/cancel$/,
	/^\/api\/scan$/,
	/^\/api\/fs\/grant-root$/,
	/^\/api\/config\/save$/,
	/^\/api\/pi\/live-image-chat\/(?:export|presets\/save|presets\/save-as)$/,
	/^\/api\/tools\/astrometry\/(?:install-cli|catalog\/download|catalog\/cancel|solve|save-solved)$/,
	/^\/api\/tools\/pcc\/(?:run|save-corrected|siril\/download-missing|siril\/cancel)$/,
	/^\/api\/tools\/preprocessing\/(?:run|scan|cancel)$/,
];
export const isOrder = (path: string, post: Fields): boolean =>
	post.dry_run !== true && ORDERS.some((one) => one.test(path));

/** These compute or write for long: they go with the hold that keeps everyone else from doing the same. */
const CLAIMED = /^\/api\/runs\/(?:start|[^/]+\/(?:resume|delete))$/;

/** Codes of an order whose end nobody knows. */
const UNKNOWN = ["ORDER_UNCLEAR", "ORDER_RELEASED", "ORDER_EXPIRED", "ORDER_MISMATCH"];

/** The backend's codes of an order that did nothing, in this page's words. */
const WORDS = {
	PLAN_CHANGED: "heldElsewhere",
	ORDER_CLAIMED: "heldElsewhere",
	ORDER_HISTORY_DAMAGED: "ordersLost",
	ORDER_NOT_RECORDED: "orderNotRecorded",
	READ_ONLY: "readOnlyHint",
	OWN_MACHINE_ONLY: "ownMachineOnly",
} as const;
function worded(code: string): string {
	const key = Object.hasOwn(WORDS, code) ? WORDS[code as keyof typeof WORDS] : undefined;
	const { translations } = webMessages;
	const { messages } = translations.find(({ locale }) => locale === document.documentElement.lang) ?? translations[0]!;
	return key === undefined ? "" : String(messages[key]);
}

const refusal = (status: number, code: string, message: string) =>
	new Response(JSON.stringify({ error: { code, message } }), {
		status,
		headers: { "Content-Type": "application/json" },
	});

export const request: typeof Pi.request = async (url, init, post) => {
	const at = placed(url);
	const method = post === undefined ? (init.method ?? "GET") : "POST";
	if (method !== "GET" && !backend.writes) return refusal(403, "READ_ONLY", worded("READ_ONLY"));
	if (post === undefined) return fetch(at, { cache: "no-store", ...init });
	const headers = { "Content-Type": "application/json" };
	if (!isOrder(url.pathname, post)) {
		return fetch(at, { ...init, method, headers, body: JSON.stringify(post) });
	}
	if (CLAIMED.test(url.pathname) && post.claims === undefined)
		throw new Error(`${url.pathname} goes without its hold`);
	return sendOrder(at, {
		...init,
		method,
		headers,
		body: JSON.stringify({ order_id: uuidv7(), order_by: backend.device, ...post }),
	});
};

/** Sends one order until the backend says what became of it, or `init.signal` ends. */
async function sendOrder(at: URL, init: RequestInit): Promise<Response> {
	const signal = init.signal ?? AbortSignal.timeout(120_000);
	for (let tries = 0; ; tries++) {
		let answer: Response | undefined;
		let said: unknown;
		try {
			answer = await fetch(at, { ...init, signal });
			// Read to its end: half an answer tells no more than none.
			const text = await answer.text();
			said = jsonOf(text);
			answer = new Response(text, { status: answer.status, headers: answer.headers });
		} catch (error) {
			if (signal.aborted) throw error;
			answer = undefined;
		}
		if (answer !== undefined) {
			const fields = isFields(said) ? said : {};
			const code = textOf(fieldsAt(fields, "error").code ?? fields.code, 80);
			if (fields.order_state === "unclear" || UNKNOWN.includes(code)) throw new Error(`the order is ${code}`);
			// Nothing was done by this request; of an earlier one that had no answer nobody knows.
			if (code === "ORDER_HISTORY_DAMAGED" && tries > 0) throw new Error("the order may have been lost");
			const isFinal = code !== "ORDER_RUNNING" && !(tries > 0 && code === "ORDER_NOT_RECORDED");
			// A proxy's word, as while the backend starts anew, is none of the backend's.
			const isIts = fields.order_state !== undefined || code !== "" || answer.status < 500;
			if (isFinal && isIts) {
				const words = fields.order_state === undefined ? worded(code) : "";
				return words === "" ? answer : refusal(answer.status, code, words);
			}
		}
		await sleep(Math.min(5000, 500 * (tries + 1)), signal);
		signal.throwIfAborted();
	}
}

function jsonOf(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}
