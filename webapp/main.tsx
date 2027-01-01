// The web interface: the table as a page of its own, served by the backend it shows.
import "@earendil-works/elanor-react/elanor.min.css";
import "./page.css";
import type { Host } from "@earendil-works/chord";
import { HostProvider } from "@earendil-works/chord/react";
import { Button } from "@earendil-works/elanor-react";
import { Component, type ReactNode, useEffect, useMemo, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { TableKind } from "../contract.ts";
import { TableRoute } from "../table-route.ts";
import { TABLE_READ, TableScreen } from "../table-view.tsx";
import { backend } from "./backend.ts";
import { languageKept } from "./device.ts";
import { followBack, goTo } from "./history.ts";
import { ownView, useReference, useStates } from "./holding.ts";
import { startHost } from "./host.ts";
import { webMessages } from "./messages.ts";
import { Notes } from "./orders-note.tsx";
import { BACKGROUND_CONTEXT } from "./shell/objects.ts";
import { onReturn } from "./waking.ts";

/** The one table there is. */
const TABLE = { workspace: "web", thing: "table" };

const hash = () => location.hash;
const onHash = (changed: () => void) => {
	addEventListener("hashchange", changed);
	return () => removeEventListener("hashchange", changed);
};
const hashOf = (view: Parameters<typeof TableRoute.format>[0]) =>
	`#/${TableRoute.format(view).map(encodeURIComponent).join("/")}`;
function viewOf(at: string) {
	try {
		const segments = at.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
		return TableRoute.parse(segments)?.value ?? "table";
	} catch {
		return "table";
	}
}

function Table() {
	const { ref, state } = useReference(TableKind.contract as never, TABLE);
	const data = useStates(state?.kind === "live" ? ref : undefined, TABLE_READ);
	const at = useSyncExternalStore(onHash, hash);
	const route = useMemo(
		() => ({
			value: viewOf(at),
			inner: [],
			go: (view: Parameters<typeof hashOf>[0]) => goTo(hashOf(view)),
			replace: (view: Parameters<typeof hashOf>[0]) => goTo(hashOf(view), { replace: true }),
		}),
		[at],
	);
	const writes = useSyncExternalStore(
		(changed) => backend.watch(changed),
		() => backend.writes,
	);
	const held = useMemo(
		() => ({ data, plain: ref, can: { read: ref, arrange: writes ? ref : undefined } }),
		[data, ref, writes],
	);
	useEffect(() => {
		ownView.table = ref;
	}, [ref]);
	if (state?.kind === "failed") throw state.cause.error;
	if (data === undefined) return null;
	// Cast: what a Pi hands a view, made of the same object.
	return <TableScreen {...({ held, route, ...TABLE } as unknown as Parameters<typeof TableScreen>[0])} />;
}

/** The words before there is a host to ask for the language. */
const plainWords = () => {
	const isGerman = (languageKept() ?? navigator.languages[0] ?? "").toLowerCase().startsWith("de");
	const find = (locale: string) => webMessages.translations.find((one) => one.locale === locale);
	return (find(isGerman ? "de" : "en") ?? webMessages.translations[0]!).messages as Readonly<Record<string, string>>;
};
function Plain({ title, hint, children }: { title?: string; hint?: string; children?: ReactNode }) {
	return (
		<main className="tile-compile-plain">
			<h1>{title}</h1>
			<p>{hint}</p>
			{children}
		</main>
	);
}

class Broken extends Component<{ readonly children: ReactNode }, { readonly error?: unknown }> {
	override state: { readonly error?: unknown } = {};
	static getDerivedStateFromError = (error: unknown) => ({ error });
	override render() {
		const { error } = this.state;
		if (error === undefined) return this.props.children;
		const words = plainWords();
		return (
			<Plain hint={error instanceof Error ? error.message : String(error)} title={words.broken}>
				<Button onClick={() => location.reload()}>{words.reload}</Button>
			</Plain>
		);
	}
}

type Asked = { readonly askAgain: (context: unknown) => Promise<unknown> };

const root = createRoot(document.getElementById("root")!);
const show = (host: Host) =>
	root.render(
		<Broken>
			<HostProvider host={host}>
				<Notes />
				<Table />
			</HostProvider>
		</Broken>,
	);

async function begin() {
	followBack();
	// An iPhone lets people enlarge a page that says it must not be: only this keeps it from doing so.
	for (const type of ["gesturestart", "gesturechange"]) {
		document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
	}
	const words = plainWords();
	for (let tries = 0; ; tries++) {
		try {
			await backend.open();
			break;
		} catch {
			root.render(<Plain hint={words.waitingHint} title={words.waiting} />);
			await new Promise((resolve) => setTimeout(resolve, Math.min(5000, 1000 * (tries + 1))));
		}
	}
	show(await startHost());
	onReturn((isLost) => {
		const look = async () => {
			if (!(await backend.wake(isLost))) return;
			// Cast: the table as `Table` holds it, for as long as it does.
			await (ownView.table as Asked | undefined)?.askAgain(BACKGROUND_CONTEXT);
		};
		look().catch((error: unknown) => console.warn("tile-compile", error));
	});
}
begin().catch((error: unknown) => {
	const words = plainWords();
	root.render(<Plain hint={error instanceof Error ? error.message : String(error)} title={words.broken} />);
});
