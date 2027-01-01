// The buttons for what fingers do by dragging: a tile, chosen by a tap on it or here, or the view goes a step each press.
import { IconButton } from "@earendil-works/elanor-react";
import type { TileName } from "../contract.ts";
import { useWords } from "../words.ts";
import { TILE_NAMES } from "./geometry.ts";
import styles from "./stage.module.css";

const WAYS = [
	["moveLeft", -1, 0],
	["moveUp", 0, -1],
	["moveDown", 0, 1],
	["moveRight", 1, 0],
] as const;

/** An arrow to the left, turned to its way, or to all four sides. */
export const Arrow = ({ way }: { readonly way?: (typeof WAYS)[number][0] }) => (
	<svg aria-hidden="true" className={styles.arrow} data-way={way} viewBox="0 0 20 20">
		<path
			d={
				way === undefined
					? "M10 2v16M2 10h16M7.5 4.5 10 2l2.5 2.5M7.5 15.5 10 18l2.5-2.5M4.5 7.5 2 10l2.5 2.5M15.5 7.5 18 10l-2.5 2.5"
					: "M16 10H4M9 5l-5 5 5 5"
			}
		/>
	</svg>
);

export function Mover(props: {
	/** Undefined for a reader, who only moves the view. */
	readonly tiles: Readonly<Record<TileName, { readonly title: string }>> | undefined;
	readonly picked: TileName | undefined;
	readonly onPick: (tile: TileName | undefined) => void;
	readonly onMove: (x: number, y: number) => void;
}) {
	const { tiles, picked, onPick, onMove } = props;
	const t = useWords();
	return (
		<section aria-label={t("moveTiles")} className={styles.mover} data-mover="" data-still="">
			{tiles !== undefined && (
				<select
					aria-label={t("moveWhat")}
					onChange={({ target }) => onPick(TILE_NAMES.find((name) => name === target.value))}
					value={picked ?? ""}
				>
					<option value="">{t("moveView")}</option>
					{TILE_NAMES.map((name) => (
						<option key={name} value={name}>
							{tiles[name].title}
						</option>
					))}
				</select>
			)}
			<div>
				{WAYS.map(([word, x, y]) => (
					<IconButton aria-label={t(word)} key={word} onClick={() => onMove(x, y)}>
						<Arrow way={word} />
					</IconButton>
				))}
			</div>
		</section>
	);
}
