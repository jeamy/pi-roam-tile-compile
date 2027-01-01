// The seam, for the page: its hooks, and the parts every place draws alike.
import type { ReactNode } from "react";
import { isLoopback, isLoopbackAddress } from "../same-machine.ts";

export {
	AddIcon,
	CloseIcon,
	ConfirmSheet,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	type Hold,
	OpenInFullIcon,
	type RouteShape,
	SearchField,
	type ThingViewProps,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useNarrowViewport,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";

/** With what the reader moves tiles and chooses runs: in a Pi the table's rights, `arrange`, tell. */
export const useOwnView = <A>(arrange: A | undefined): A | undefined => arrange;

/** Whether the reader sits at the machine the backend at `address` runs on: what opens there is seen there alone. */
export const useIsThere = (address: string): boolean => isLoopback(location.hostname) && isLoopbackAddress(address);

/** Whether the reader may delete a run: in a Pi an owner. */
export const useMayDelete = (owner: boolean): boolean => owner;

/** The settings of a page that has no frame around the table: a Pi has its own. */
export const PageMenu = (): ReactNode => null;
