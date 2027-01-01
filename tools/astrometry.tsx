// Astrometry: ASTAP with its catalogs, a picture to solve, and what came of it.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { useIsTouched } from "../mobile/shape.ts";
import { ErrorLine, useAction } from "../shell/page.ts";
import { Labelled, PathField, TextField } from "../tiles/fields.tsx";
import { Facts, Panel } from "../tiles/parts.tsx";
import shared from "../tiles/resume.module.css";
import { useWords } from "../words.ts";
import { CATALOGS } from "./facts.ts";
import { PictureField, useFormEdit } from "./fields.tsx";
import { type CatalogId, orderOf, resultJob, type Solved } from "./model.ts";
import { JobState, OrderButton } from "./order.tsx";
import { named, solvedFiles } from "./paths.ts";
import { jobOf, useIsOwner, useTools } from "./state.tsx";
import { type Part, Steps } from "./steps.tsx";
import styles from "./tools.module.css";
import { declination, hours, sizeWords, useToolWords } from "./words.ts";

export function Astrometry() {
	const w = useToolWords();
	const { tools, address } = useTools();
	const edit = useFormEdit();
	const isTouched = useIsTouched();
	const { image, radius } = tools.form;
	const solved = resultJob(tools.jobs, "solve", address);
	const fields = (
		<>
			<PictureField field="image" label={w("picture")} onTake={(image) => edit({ image })} value={image} />
			<Labelled hint={w("radiusHint")} label={w("radius")}>
				{(id, hint) => (
					<TextField
						{...(hint === undefined ? {} : { describedBy: hint })}
						disabled={edit.isOff}
						field="radius"
						id={id}
						numeric
						onTake={(typed) =>
							/^\d{1,3}$/.test(typed.trim()) ? edit({ radius: Number(typed) }) : w("radiusHint")
						}
						value={String(radius)}
					/>
				)}
			</Labelled>
			<p className={shared.note}>{w("solveHint")}</p>
		</>
	);
	const start = (
		<>
			{image !== "" && (
				<p className={shared.note} data-solve-files="">
					{w("writes")}: <code>{solvedFiles(image).join(", ")}</code>
				</p>
			)}
			<OrderButton disabled={image === ""} label={w("solve")} order={orderOf("solve")} primary />
			<JobState kind="solve" />
		</>
	);
	const solution = solved?.solved != null && <Solution key={solved.at} of={solved.at} solved={solved.solved} />;
	const { astap } = tools;
	const isReady = astap !== null && astap.program !== "" && astap.catalogs.length > 0;
	if (isTouched) {
		const none = w("nothingChosen");
		const parts: Part[] = [
			{ id: "astap", title: w("astap"), isSet: isReady, body: <Astap /> },
			{
				id: "picture",
				title: w("picture"),
				isSet: image !== "",
				body: <Panel title={w("picture")}>{fields}</Panel>,
			},
			{
				...{ id: "start", title: w("stepStart"), isSet: solved?.solved != null },
				body: (
					<>
						<Panel title={w("solve")}>
							<Facts
								rows={[
									[w("picture"), image === "" ? none : <code key="image">{image}</code>],
									[w("radius"), `${radius}°`],
									[w("astap"), astap === null || astap.program === "" ? w("notFound") : astap.program],
									[w("catalogs"), astap?.catalogs.map((id) => id.toUpperCase()).join(", ") || none],
								]}
							/>
							{start}
						</Panel>
						{solution}
					</>
				),
			},
		];
		return <Steps first={isReady ? 1 : 0} parts={parts} />;
	}
	return (
		<div className={shared.columns}>
			<div className={shared.column}>
				<Panel title={w("solve")}>
					{fields}
					{start}
				</Panel>
				{solution}
			</div>
			<div className={shared.column}>
				<Astap />
			</div>
		</div>
	);
}

/** What ASTAP needs: its program and a star catalog. */
function Astap() {
	const w = useToolWords();
	const t = useWords();
	const { tools, act, manage } = useTools();
	const { astap, form } = tools;
	const isOwner = useIsOwner();
	const looking = useAction(act);
	const setting = useAction(manage);
	const [away, setAway] = useState(false);
	const canSet = manage !== undefined && isOwner;
	const isTouched = useIsTouched();
	const set = async (part: { program?: string; dataDir?: string }) => {
		if (manage === undefined) return { ok: false, error: "" } as const;
		const result = await setting.run((ctx) => manage.setAstap(part, ctx));
		if (result.kind === "done") return { ok: true, value: null } as const;
		return { ok: false, error: result.kind === "failed" ? result.error : "" } as const;
	};
	const look = async () => {
		if (act === undefined) return;
		const result = await looking.run((ctx) => act.lookTool({ what: "astap" }, ctx));
		setAway(result.kind === "done" && result.value.problem !== "");
	};
	return (
		<Panel title={w("astap")}>
			{astap !== null && (
				<div data-astap={astap.program === "" ? "none" : "found"}>
					<Facts
						rows={[
							[w("program"), astap.program === "" ? w("notFound") : <code key="program">{astap.program}</code>],
							[w("dataDir"), <code key="folder">{astap.dataDir}</code>],
						]}
					/>
				</div>
			)}
			{act !== undefined && (
				<>
					<Button data-look="astap" hierarchy="secondary" onClick={() => void look()} pending={looking.pending}>
						{w(astap === null ? "find" : "findAgain")}
					</Button>
					<p className={shared.note}>{w("findHint")}</p>
				</>
			)}
			<ErrorLine text={looking.error || (away ? w("lookFailed") : "")} />
			{isTouched && !canSet ? (
				<p className={shared.note} data-astap-elsewhere="">
					{w("setElsewhere")}
				</p>
			) : (
				<>
					<Labelled hint={w("dataDirHint")} label={w("dataDir")}>
						{(id) => (
							<PathField
								disabled={!canSet}
								field="dataDir"
								files={false}
								id={id}
								onTake={(dataDir) => set({ dataDir: dataDir.trim() })}
								value={form.dataDir}
							/>
						)}
					</Labelled>
					<Labelled hint={w("programHint")} label={w("programPath")}>
						{(id) => (
							<TextField
								disabled={!canSet}
								field="program"
								id={id}
								mono
								onTake={(program) => set({ program: program.trim() })}
								value={form.program}
							/>
						)}
					</Labelled>
				</>
			)}
			{isOwner && <OrderButton label={w("install")} order={orderOf("install")} />}
			<JobState kind="install" />
			<h4>{w("catalogs")}</h4>
			<ul className={styles.catalogs}>
				{(Object.keys(CATALOGS) as CatalogId[]).map((id) => (
					<li data-catalog={id} key={id}>
						<span>
							<b>{id.toUpperCase()}</b> {sizeWords(t, CATALOGS[id].bytes)}
							{astap !== null && (
								<small>
									{" "}
									{w(
										astap.catalogs.includes(id)
											? "catalogInstalled"
											: astap.leftovers.includes(id)
												? "catalogLeftover"
												: "catalogMissing",
									)}
								</small>
							)}
						</span>
						{astap?.leftovers.includes(id) ? (
							<OrderButton label={w("anew")} order={orderOf("catalog", { catalog: id, restart: true })} />
						) : (
							astap?.catalogs.includes(id) !== true && (
								<OrderButton label={w("load")} order={orderOf("catalog", { catalog: id })} />
							)
						)}
					</li>
				))}
			</ul>
			<JobState kind="catalog" />
		</Panel>
	);
}

function Solution({ solved, of }: { readonly solved: Solved; readonly of: string }) {
	const w = useToolWords();
	const t = useWords();
	const { tools, act } = useTools();
	const { image, wcs, ra, dec, scale, rotation, width, height } = solved;
	const [target, setTarget] = useState(named(image, "_solved"));
	const none = w("notTold");
	return (
		<Panel title={w("solution")}>
			<div data-solution="">
				<Facts
					rows={[
						[w("picture"), <code key="image">{image}</code>],
						[w("centre"), ra === null || dec === null ? none : `${hours(ra)}, ${declination(dec)}`],
						[w("scale"), scale === null ? none : w("scaleValue", t("number", scale, 3))],
						[w("rotation"), rotation === null ? none : `${t("number", rotation, 2)}°`],
						[
							w("field"),
							width === null || height === null
								? none
								: `${t("number", width, 2)}° × ${t("number", height, 2)}°`,
						],
						[w("solutionFile"), <code key="wcs">{wcs}</code>],
					]}
				/>
			</div>
			{act !== undefined && (
				<>
					<Labelled label={w("saveAs")}>
						{(id) => (
							<TextField
								field="saveSolved"
								id={id}
								mono
								onTake={(typed) => {
									setTarget(typed.trim());
									return Promise.resolve({ ok: true, value: null });
								}}
								value={target}
							/>
						)}
					</Labelled>
					<OrderButton label={w("save")} order={orderOf("saveSolved", { target, of })} />
				</>
			)}
			<JobState kind="saveSolved" />
			{jobOf(tools, "saveSolved")?.state === "done" && (
				<p className={shared.note}>
					<code>{jobOf(tools, "saveSolved")?.files.join(", ")}</code>
				</p>
			)}
		</Panel>
	);
}
