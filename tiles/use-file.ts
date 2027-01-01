// Opening and saving what an address of the Pi serves: the address is asked for at the press.
import { useAction } from "../shell/page.ts";
import type { Reading } from "../table-view.tsx";

type Asked = (ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0]) => Promise<string>;

export function useServed(able: Reading | undefined) {
	const action = useAction(able);
	const absolute = (url: string) => new URL(url, location.href).href;
	/** On a page of its own that has nothing of this one. */
	const open = async (address: Asked) => {
		// Opened within the press, or the browser takes it for a popup; its address comes a moment later.
		const page = window.open("about:blank", "_blank");
		if (page === null) return;
		page.opener = null;
		const result = await action.run(address);
		if (result.kind === "done") page.location.replace(absolute(result.value));
		else page.close();
	};
	/** Saved under the name it is sent with, else under `name`. */
	const save = async (address: Asked, name = "") => {
		const result = await action.run(address);
		if (result.kind !== "done") return;
		const link = document.createElement("a");
		link.href = absolute(result.value);
		link.download = name;
		link.click();
	};
	return { open, save, error: action.error };
}
