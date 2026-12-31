// The tools large, one part at a time.
import { SegmentedControl } from "@earendil-works/elanor-react";
import { useState } from "react";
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

	return (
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
			{part === "astrometry" && <Astrometry />}
			{part === "pcc" && <Pcc />}
			{part === "stack" && <RawStack onSolve={() => setPart("astrometry")} />}
		</div>
	);
}
