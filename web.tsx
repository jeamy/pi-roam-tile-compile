// The table on the page: its view, its Settings part (the backend's address) and its texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { LayersIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { aiMessages } from "./ai/messages.ts";
import { TableKind, TableView } from "./contract.ts";
import { messages } from "./messages.ts";
import { TableRoute } from "./table-route.ts";
import { SETTINGS_READ, TableSettings } from "./table-settings.tsx";
import { TABLE_READ, TableScreen } from "./table-view.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, TableKind, {
		title: messages.message("kindTitle"),
		icon: LayersIcon,
		views: [
			{
				id: TableView,
				title: messages.message("view"),
				area: "main",
				component: TableScreen,
				route: TableRoute,
				read: TABLE_READ,
			},
		],
		settings: { component: TableSettings, read: SETTINGS_READ },
	});
	self.contribute(Translations, [...messages.translations, ...aiMessages.translations]);
});
