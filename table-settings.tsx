import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import type { TableKind } from "./contract.ts";
import { messages } from "./messages.ts";

export const SETTINGS_READ = ["address"] as const;

/** The backend's address: a field for an owner of the Pi, a line for everyone else. */
export function TableSettings({ held, readOnly }: ThingSettingsProps<typeof TableKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const { address } = held.data;
	// The server refuses everyone else (`checkOwner`).
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const manage = readOnly || !owner ? undefined : held.can.manage;
	const action = useAction(held);
	const id = useId();
	const [draft, setDraft] = useState<string>();
	if (manage === undefined) {
		return (
			<Text>
				{t("address")}: {address}
			</Text>
		);
	}
	const save = async () => {
		const result = await action.run((ctx) => manage.setAddress({ address: draft ?? address }, ctx));
		if (result.kind === "done") setDraft(undefined);
	};
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<Stack gap="xSmall">
				<label htmlFor={id}>{t("address")}</label>
				<Input
					id={id}
					data-tile-compile-address=""
					inputMode="url"
					maxLength={300}
					onChange={(event) => setDraft(event.currentTarget.value)}
					value={draft ?? address}
				/>
				<Text>{t("addressHint")}</Text>
				<div>
					<Button disabled={(draft ?? address) === address || draft === ""} pending={action.pending} type="submit">
						{t("save")}
					</Button>
				</div>
				<ErrorLine text={action.error} />
			</Stack>
		</form>
	);
}
