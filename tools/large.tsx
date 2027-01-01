// The tools large, one part at a time.
import { SegmentedControl } from "@earendil-works/elanor-react";
import { useState } from "react";
import { useIsTouched } from "../mobile/shape.ts";
import shared from "../tiles/resume.module.css";
import { Astrometry } from "./astrometry.tsx";
import { Pcc } from "./pcc.tsx";
import { RawStack } from "./stack.tsx";
import { useTools } from "./state.tsx";
import { useToolWords } from "./words.ts";

const PARTS = ["astrometry", "pcc", "stack"] as const;
type Part = (typeof PARTS)[number];

export function ToolsLarge() {
	const w = useToolWords();
	const { act } = useTools();
	const [part, setPart] = useState<Part>("astrometry");
	const isTouched = useIsTouched();
	const tool = (
		<>
			{part === "astrometry" && <Astrometry />}
			{part === "pcc" && <Pcc />}
			{part === "stack" && <RawStack onSolve={() => setPart("astrometry")} />}
		</>
	);
	const head = (
		<div className={shared.resume} data-tools={part}>
			<SegmentedControl.Root
				aria-label={w("parts")}
				onValueChange={([next]) => next !== undefined && setPart(next as Part)}
				value={[part]}
			>
				{PARTS.map((one) => (
					<SegmentedControl.Item data-tools-part={one} key={one} value={one}>
						{w(one)}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			{act === undefined && (
				<p className={shared.note} data-tools-who="">
					{w("who")}
				</p>
			)}
			{!isTouched && tool}
		</div>
	);
	// The tool's lower edge stays in sight only as a part of what is scrolled itself.
	return (
		<>
			{head}
			{isTouched && tool}
		</>
	);
}
