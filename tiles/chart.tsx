import type { Series } from "../contract.ts";
import { useWords } from "../words.ts";
import styles from "./tiles.module.css";

/**
 * A course over the frames: a line that breaks where nothing was measured, its lowest and highest value
 * beside it, the points with a frame left out marked.
 */
export function Chart(props: {
	readonly name: string;
	readonly series: Series;
	/** The line's size; the picture is scaled to its place, its texts with it. */
	readonly width?: number;
	readonly height: number;
	readonly look: "frames" | "config" | "run";
	readonly px?: true;
}) {
	const { name, series, width = 640, height, look, px } = props;
	const t = useWords();
	const { points, frames, lost } = series;
	const values = points.filter((point) => point !== null);
	const [low, high] = [Math.min(...values), Math.max(...values)];
	const y = (value: number) => height - 8 - ((value - low) / (high - low || 1)) * (height - 20);
	const x = (at: number) => (points.length === 1 ? width / 2 : (at / (points.length - 1)) * width);
	const text = (value: number) => {
		// A small value keeps its digits: measured as 0.004, it is not 0.
		const number = t("number", value, Math.abs(value) < 0.1 ? 4 : 2);
		return px ? t("px", number) : number;
	};
	return (
		<svg
			aria-label={t("course", name, text(low), text(high), frames)}
			className={styles.chart}
			data-look={look}
			role="img"
			viewBox={`0 0 ${width + 60} ${height + 16}`}
		>
			{lost.map((at) => (
				<rect
					className={styles.left}
					height={height}
					key={at}
					width={width / points.length}
					x={(at / points.length) * width}
					y={0}
				/>
			))}
			<path className={styles.grid} d={`M0 ${y(low)}H${width}M0 ${y(high)}H${width}`} />
			<path
				className={styles.course}
				d={points
					.map((point, at) => {
						if (point === null) return "";
						const alone = (points[at - 1] ?? null) === null && (points[at + 1] ?? null) === null;
						const start = (points[at - 1] ?? null) === null;
						const spot = `${x(at).toFixed(1)} ${y(point).toFixed(1)}`;
						// A point between two gaps is a dot: a line needs a second point.
						return `${start ? "M" : "L"}${spot}${alone ? "h0.1" : ""}`;
					})
					.join("")}
			/>
			<text x={width + 6} y={y(high) + 4}>
				{text(high)}
			</text>
			{low !== high && (
				<text x={width + 6} y={y(low) + 4}>
					{text(low)}
				</text>
			)}
			<text x={0} y={height + 12}>
				{t("frame", 1)}
			</text>
			<text textAnchor="end" x={width} y={height + 12}>
				{t("frame", frames)}
			</text>
		</svg>
	);
}
