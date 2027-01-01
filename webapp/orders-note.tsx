// What the reader has to know above all views: that the page only reads, and orders whose end nobody knows.
import { Button } from "@earendil-works/elanor-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { fromBase64 } from "../bytes.ts";
import { dayTime } from "../words.ts";
import { backend } from "./backend.ts";
import { webMessages } from "./messages.ts";
import styles from "./orders-note.module.css";
import { type OpenOrder, openOrders, releaseOrder } from "./shell/orders.ts";
import { ConfirmSheet, useMessages } from "./shell/page.tsx";

export function Notes() {
	const { t } = useMessages(webMessages);
	const writes = useSyncExternalStore(
		(changed) => backend.watch(changed),
		() => backend.writes,
	);
	return writes ? (
		<Orders />
	) : (
		<p className={styles.note} data-read-only="">
			<b>{t("readOnly")}.</b> {t("readOnlyHint")}
		</p>
	);
}

/** Orders a person has to look at: their end is unknown, or they hang. */
function Orders() {
	const { t } = useMessages(webMessages);
	const [orders, setOrders] = useState<readonly OpenOrder[]>([]);
	const [asked, setAsked] = useState<OpenOrder>();
	const look = useCallback(async () => {
		const open = await openOrders(AbortSignal.timeout(15_000)).catch(() => undefined);
		if (open !== undefined) setOrders(open.filter(({ state, hung }) => state === "unclear" || hung));
	}, []);
	useEffect(() => {
		void look();
		return backend.watchOrders(() => void look());
	}, [look]);
	/** A run's id stands encoded in the path, as it may hold slashes. */
	const readable = (path: string) =>
		path.replace(/^\/api\//, "").replace(/b64_([\w-]+)/g, (whole, id: string) => {
			const bytes = fromBase64(id.replaceAll("-", "+").replaceAll("_", "/"));
			return bytes === undefined ? whole : new TextDecoder().decode(bytes);
		});
	const what = ({ path, subject, lost }: OpenOrder) =>
		lost > 0 ? t("lostOrders") : [readable(path), ...subject].filter(Boolean).join(", ");
	return (
		<>
			{orders.length > 0 && (
				<details className={styles.note} data-open-orders="">
					<summary>{t("openOrders", orders.length)}</summary>
					<p>{t("openOrdersHint")}</p>
					<ul>
						{orders.map((order) => (
							<li key={order.id}>
								<span>
									{what(order)}
									<small>
										{dayTime(order.at)}
										{order.by !== "" && `, ${t("by", order.by)}`}
										{order.hung && `. ${t("hungOrder")}`}
									</small>
								</span>
								<Button hierarchy="secondary" onClick={() => setAsked(order)}>
									{t("release")}
								</Button>
							</li>
						))}
					</ul>
				</details>
			)}
			{asked !== undefined && (
				<ConfirmSheet
					act={t("release")}
					danger={asked.hung}
					data={{ "data-release": "" }}
					onClose={() => setAsked(undefined)}
					onConfirm={async () => {
						await releaseOrder(asked.id, asked.hung);
						await look();
					}}
					text={
						<>
							<p>{what(asked)}</p>
							<p>{asked.hung ? t("hungOrder") : t("openOrdersHint")}</p>
						</>
					}
					title={t("releaseTitle")}
				/>
			)}
		</>
	);
}
