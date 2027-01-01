// The seam, for the page: its hooks, and the parts every place draws alike.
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

/** Whether the reader may delete a run: in a Pi an owner. */
export const useMayDelete = (owner: boolean): boolean => owner;
