// The page's own settings, behind a small button: how it looks and its language, kept on this device.
import { LocaleChoice } from "@earendil-works/chord";
import { useMessages } from "@earendil-works/chord/react";
import { SettingsIcon } from "@earendil-works/elanor-icons-react/settings";
import { type CSSProperties, useId, useRef, useState } from "react";
import { chooseLook, type Look, lookNow } from "./device.ts";
import { useReference, useStates } from "./holding.ts";
import { webMessages } from "./messages.ts";
import styles from "./page-menu.module.css";
import { BACKGROUND_CONTEXT } from "./shell/objects.ts";

const NONE = {};
const PICK = ["pick"];
type Chooses = { readonly choose: (locale: string | null, context: unknown) => Promise<unknown> };

export function PageMenu() {
	const { t } = useMessages(webMessages);
	const id = useId();
	const button = useRef<HTMLButtonElement>(null);
	const [at, setAt] = useState<CSSProperties>({});
	const [look, setLook] = useState(lookNow);
	const { ref, state } = useReference(LocaleChoice as never, NONE);
	const language = String(useStates(state?.kind === "live" ? ref : undefined, PICK)?.pick ?? "");
	return (
		<>
			<button
				aria-label={t("settings")}
				className={styles.gear}
				data-page-menu=""
				popoverTarget={id}
				ref={button}
				title={t("settings")}
				type="button"
			>
				<SettingsIcon />
			</button>
			<div
				className={styles.menu}
				data-page-settings=""
				id={id}
				onBeforeToggle={() => {
					// Below the button, at its right edge: where it is as it opens.
					const { bottom, right } = button.current!.getBoundingClientRect();
					setAt({ insetBlockStart: bottom + 6, insetInlineEnd: Math.max(8, innerWidth - right) });
				}}
				popover="auto"
				style={at}
			>
				<Choice
					name={t("look")}
					onChoose={(to) => {
						chooseLook(to as Look);
						setLook(to as Look);
					}}
					options={[
						["", t("asDevice")],
						["light", t("light")],
						["dark", t("dark")],
					]}
					value={look}
				/>
				<Choice
					name={t("language")}
					onChoose={(to) => {
						// Cast: the contract's one method.
						void (ref as Chooses | undefined)?.choose(to || null, BACKGROUND_CONTEXT);
					}}
					options={[
						["", t("asDevice")],
						["de", "Deutsch"],
						["en", "English"],
					]}
					value={language}
				/>
				<p>{t("kept")}</p>
			</div>
		</>
	);
}

function Choice(props: {
	readonly name: string;
	readonly value: string;
	readonly options: readonly (readonly [value: string, name: string])[];
	readonly onChoose: (value: string) => void;
}) {
	const { name, value, options, onChoose } = props;
	const group = useId();
	return (
		<fieldset>
			<legend>{name}</legend>
			{options.map(([one, words]) => (
				<label key={one}>
					<input
						checked={value === one}
						data-choose={one || "device"}
						name={group}
						onChange={() => onChoose(one)}
						type="radio"
					/>
					{words}
				</label>
			))}
		</fieldset>
	);
}
