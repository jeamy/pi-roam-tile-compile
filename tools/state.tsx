// What the tools' parts on the page share: how the tools stand, and what the reader may do with them.
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext } from "react";
import type { Monitor } from "../contract.ts";
import type { Arranger, Manager, Reading } from "../table-view.tsx";
import { jobsOf, type OrderKind, type ToolJob, type Tools } from "./model.ts";

export type ToolsState = {
	readonly tools: Tools;
	/** The backend the table asks now. */
	readonly address: string;
	readonly monitor: Monitor | null;
	readonly read: Reading | undefined;
	/** Sets the form; undefined for a reader. */
	readonly edit: Arranger | undefined;
	/** Runs the tools; undefined for who isn't an Admin of the Pi. The server decides it again. */
	readonly act: Arranger | undefined;
	/** Sets ASTAP's program and folder; the server lets an owner of the Pi alone do it. */
	readonly manage: Manager | undefined;
};
const Context = createContext<ToolsState | undefined>(undefined);
export const ToolsProvider = Context.Provider;
export function useTools(): ToolsState {
	const state = useContext(Context);
	if (state === undefined) throw new Error("tile-compile: a tool outside the table");
	return state;
}

export const jobOf = ({ jobs }: Tools, kind: OrderKind): ToolJob | undefined => jobsOf(jobs, kind)[0];

/** Whether the reader is an owner of the Pi, as far as the page knows. */
export function useIsOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}
