// Colour calibration with catalog stars: the picture with its solution, the star catalogs, the values, and the result.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { useDesk } from "../desk.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { ErrorLine, useAction } from "../shell/page.ts";
import { Labelled, PathField, TextField } from "../tiles/fields.tsx";
import { Facts, Panel } from "../tiles/parts.tsx";
import shared from "../tiles/resume.module.css";
import { useWords } from "../words.ts";
import { SIRIL_MB } from "./facts.ts";
import { PictureField, useFormEdit, useSetValues } from "./fields.tsx";
import { type Calibrated, type Look, orderOf, resultJob } from "./model.ts";
import { JobState, OrderButton } from "./order.tsx";
import { calibratedFiles, named, wcsOf } from "./paths.ts";
import { jobOf, useTools } from "./state.tsx";
import { type Part, Steps } from "./steps.tsx";
import styles from "./tools.module.css";
import { ValueList } from "./value-list.tsx";
import { pccParams } from "./values.ts";
import { sizeWords, useToolWords } from "./words.ts";

const SOLUTION = /\.(wcs|fits?|fts)$/i;

export function Pcc() {
	const w = useToolWords();
	const { tools, address } = useTools();
	const edit = useFormEdit();
	const isTouched = useIsTouched();
	const { pccImage, wcs, output } = tools.form;
	const solved = resultJob(tools.jobs, "solve", address)?.solved ?? null;
	// One that failed shows how far it got, with nothing to save.
	const last = jobOf(tools, "pcc");
	const job = last?.state === "failed" ? last : resultJob(tools.jobs, "pcc", address);
	/** With the solution's usual name, and one for the result that no run has: a run goes on with its `_pcc`. */
	const choose = (image: string, solution = wcsOf(image)) =>
		edit({ pccImage: image, wcs: solution, output: named(image, "_pcc_tool") });
	const fields = (
		<>
			<p className={shared.note}>{w("calibrateHint")}</p>
			<PictureField field="pccImage" label={w("picture")} onTake={(path) => choose(path)} value={pccImage} />
			{solved !== null && solved.image !== pccImage && !edit.isOff && (
				<Button
					data-take-solved=""
					density="compact"
					hierarchy="secondary"
					onClick={() => void choose(solved.image, solved.wcs)}
				>
					{w("takeSolved")}
				</Button>
			)}
			<Labelled label={w("wcs")}>
				{(id) => (
					<PathField
						accept={SOLUTION}
						disabled={edit.isOff}
						field="wcs"
						files
						id={id}
						onTake={(wcs) => edit({ wcs })}
						value={wcs}
					/>
				)}
			</Labelled>
			<Labelled hint={w("outputHint")} label={w("output")}>
				{(id) => (
					<TextField
						disabled={edit.isOff}
						field="output"
						id={id}
						mono
						onTake={(output) => edit({ output })}
						value={output}
					/>
				)}
			</Labelled>
		</>
	);
	const start = (
		<>
			{output !== "" && (
				<p className={shared.note} data-pcc-files="">
					{w("writes")}: <code>{calibratedFiles(output).join(", ")}</code>
				</p>
			)}
			<OrderButton disabled={pccImage === ""} label={w("calibrate")} order={orderOf("pcc")} primary />
			<JobState kind="pcc" />
		</>
	);
	const result = job?.calibrated != null && <Result key={job.at} made={job.calibrated} of={job.at} />;
	if (isTouched) {
		const none = w("nothingChosen");
		const { siril } = tools;
		const have = siril === null ? none : w("sirilHave", siril.total - siril.missing.length, siril.total);
		const parts: Part[] = [
			{
				...{ id: "picture", title: w("picture"), isSet: pccImage !== "" && wcs !== "" },
				body: <Panel title={w("picture")}>{fields}</Panel>,
			},
			{ id: "catalogs", title: w("catalogs"), isSet: siril?.missing.length === 0, body: <Catalogs /> },
			{ id: "values", title: w("values"), isSet: true, body: <Values /> },
			{
				...{ id: "start", title: w("stepStart"), isSet: job?.calibrated != null },
				body: (
					<>
						<Panel title={w("calibrate")}>
							<Facts
								rows={[
									[w("picture"), pccImage === "" ? none : <code key="image">{pccImage}</code>],
									[w("wcs"), wcs === "" ? none : <code key="wcs">{wcs}</code>],
									[w("siril"), have],
									[w("ownValues"), String(Object.keys(tools.form.pcc).length)],
								]}
							/>
							{start}
						</Panel>
						{result}
					</>
				),
			},
		];
		return <Steps parts={parts} />;
	}
	return (
		<div className={shared.columns}>
			<div className={shared.column}>
				<Panel title={w("calibrate")}>
					{fields}
					{start}
				</Panel>
				{result}
			</div>
			<div className={shared.column}>
				<Catalogs />
				<Values />
			</div>
		</div>
	);
}

/** Has the backend look for something; says so when it doesn't answer. */
function LookButton({ what, label }: { readonly what: Look; readonly label: string }) {
	const w = useToolWords();
	const { act } = useTools();
	const looking = useAction(act);
	const [away, setAway] = useState(false);
	if (act === undefined) return null;
	const look = async () => {
		const result = await looking.run((ctx) => act.lookTool({ what }, ctx));
		setAway(result.kind === "done" && result.value.problem !== "");
	};
	return (
		<>
			<Button data-look={what} hierarchy="secondary" onClick={() => void look()} pending={looking.pending}>
				{label}
			</Button>
			<ErrorLine text={looking.error || (away ? w("lookFailed") : "")} />
		</>
	);
}

function Catalogs() {
	const w = useToolWords();
	const t = useWords();
	const { siril, online } = useTools().tools;
	const missing = siril?.missing ?? [];
	const size = missing.reduce((sum, part) => sum + (SIRIL_MB[part] ?? 0), 0) * 1e6;
	return (
		<Panel title={w("siril")}>
			{siril !== null && (
				<div data-siril={missing.length === 0 ? "complete" : "missing"}>
					<Facts
						rows={[
							[w("folder"), <code key="folder">{siril.folder}</code>],
							[w("catalogInstalled"), w("sirilHave", siril.total - missing.length, siril.total)],
							...(missing.length === 0 ? [] : [[w("size"), w("sizeAbout", sizeWords(t, size))] as const]),
						]}
					/>
				</div>
			)}
			<div className={shared.actions}>
				<LookButton label={w(siril === null ? "find" : "findAgain")} what="siril" />
				{missing.length > 0 && <OrderButton label={w("loadMissing")} order={orderOf("siril")} />}
			</div>
			<JobState kind="siril" />
			<h4>{w("online")}</h4>
			{online !== null && (
				<ul className={shared.list} data-online="">
					{online.sources.map(({ name, ok, ms, words }) => (
						<li key={name}>
							{name}: {w(ok ? "reachable" : "unreachable")}
							{ok && ms !== null && `, ${w("ms", t("number", ms, 0))}`}
							{words !== "" && <small lang="en">{words}</small>}
						</li>
					))}
				</ul>
			)}
			<LookButton label={w("checkOnline")} what="online" />
			<p className={shared.note}>{w("checkOnlineHint")}</p>
		</Panel>
	);
}

function Values() {
	const w = useToolWords();
	const { tools } = useTools();
	const { byPath, savedOf } = useDesk();
	const set = useSetValues("pcc");
	const { pcc } = tools.form;
	const params = pccParams(byPath);
	return (
		<Panel title={w("values")}>
			<p className={shared.note}>
				{w("valuesNote")} {w("valuesOwn")}
			</p>
			<details className={styles.values} data-values="">
				<summary>{w("own", Object.keys(pcc).length)}</summary>
				<ValueList
					baseOf={(path) => savedOf(path) ?? params.find((param) => param.path === path)?.fallback}
					onSet={set}
					params={params}
					set={pcc}
				/>
			</details>
		</Panel>
	);
}

function Result({ made, of }: { readonly made: Calibrated; readonly of: string }) {
	const w = useToolWords();
	const t = useWords();
	const { act } = useTools();
	const { output, channels, source, catalogStars, fitted, clipped, residual, condition, matrix } = made;
	const [target, setTarget] = useState(output === "" ? "" : named(output, "_corrected"));
	const number = (value: number | null, digits = 0) => (value === null ? w("notTold") : t("number", value, digits));
	return (
		<Panel title={w("result")}>
			<div data-calibrated="">
				<Facts
					rows={[
						...(output === "" ? [] : [[w("picture"), <code key="output">{output}</code>] as const]),
						...(channels.length === 0
							? []
							: [[w("channels"), <code key="channels">{channels.join(", ")}</code>] as const]),
						[w("starSource"), source === "" ? w("notTold") : source],
						[w("catalogStars"), number(catalogStars)],
						[w("fitted"), number(fitted)],
						[w("clipped"), number(clipped)],
						[w("residual"), number(residual, 4)],
						[w("condition"), number(condition, 3)],
						...(matrix.length === 0
							? []
							: [
									[w("factors"), matrix.map((row, at) => t("number", row[at]!, 4)).join(" / ")] as const,
									[
										w("matrix"),
										<span className={styles.matrix} key="matrix">
											{matrix.map((row) => row.map((one) => t("number", one, 4)).join("  ")).join("\n")}
										</span>,
									] as const,
								]),
					]}
				/>
			</div>
			{act !== undefined && output !== "" && (
				<>
					<Labelled label={w("saveAs")}>
						{(id) => (
							<TextField
								field="savePcc"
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
					<OrderButton label={w("save")} order={orderOf("savePcc", { target, of })} />
				</>
			)}
			<JobState kind="savePcc" />
		</Panel>
	);
}
