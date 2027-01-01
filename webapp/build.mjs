// Builds the web interface into a folder any web server can serve at any path, as the backend does at `/ui/`. Below that
// the backend has files of its own in `i18n/`: the build has no such folder.
//   npm run build:web [-- <folder>]
// The core is built as it is: only its seam, `shell/`, is another one here (`webapp/shell/`).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT = resolve(process.argv[2] ?? join(ROOT, "dist/web"));
/** As esbuild writes what it names files by: the backend lets a browser keep those for good. */
const MARKS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const modules = join(ROOT, "node_modules");
const read = (path) => readFileSync(path, "utf8");
const manifest = JSON.parse(read(join(ROOT, "package.json")));

// What is built has to be what was tried: the exact versions, whatever npm found.
for (const [name, wanted] of Object.entries({ ...manifest.devDependencies, ...manifest.dependencies })) {
	const found = JSON.parse(read(join(modules, name, "package.json"))).version;
	if (found !== wanted) throw new Error(`${name} is ${found}, not ${wanted}: run npm ci`);
}

const seam = {
	name: "seam",
	setup(builder) {
		builder.onResolve({ filter: /^\./ }, ({ path, resolveDir }) => {
			const at = resolve(resolveDir, path);
			if (dirname(at) !== join(ROOT, "shell")) return undefined;
			const name = basename(at, ".ts");
			const own = ["ts", "tsx"].map((end) => join(ROOT, "webapp/shell", `${name}.${end}`)).find(existsSync);
			return own === undefined ? { errors: [{ text: `the web page has no shell/${name}` }] } : { path: own };
		});
		builder.onResolve({ filter: /^@earendil-works\/pi-roam|^node:/ }, ({ path, importer }) => ({
			errors: [{ text: `${relative(ROOT, importer)} takes ${path}, which only a Pi has` }],
		}));
	},
};

const { metafile } = await build({
	absWorkingDir: ROOT,
	entryPoints: { app: "webapp/main.tsx", look: "webapp/look.css" },
	outdir: OUT,
	bundle: true,
	write: false,
	metafile: true,
	...{ format: "esm", platform: "browser", target: ["chrome122", "firefox127", "safari17.4"], jsx: "automatic" },
	...{ minify: true, legalComments: "none", charset: "utf8" },
	...{ entryNames: "[name]-[hash]", assetNames: "fonts/[name]-[hash]", loader: { ".woff2": "file" } },
	define: { "process.env.NODE_ENV": '"production"' },
	plugins: [seam],
}).then((result) => {
	// The folder is emptied only once there is something to put into it.
	if (existsSync(OUT) && readdirSync(OUT).length > 0 && !existsSync(join(OUT, "index.html"))) {
		throw new Error(`${OUT} holds something else`);
	}
	rmSync(OUT, { recursive: true, force: true });
	for (const { path, contents } of result.outputFiles) {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, contents);
	}
	return result;
});

// The sign for a home screen, each file named by its content as the others are.
const ICONS = [
	{ file: "app-192.png", size: 192, purpose: "any" },
	{ file: "app-512.png", size: 512, purpose: "any" },
	{ file: "maskable-512.png", size: 512, purpose: "maskable" },
	{ file: "touch-180.png", size: 180 },
].map(({ file, ...icon }) => {
	const bytes = readFileSync(join(ROOT, "webapp/icons", file));
	const mark = [...createHash("sha256").update(bytes).digest()].map((byte) => MARKS[byte % 32]).join("");
	const name = `icons/${basename(file, ".png")}-${mark.slice(0, 8)}.png`;
	mkdirSync(join(OUT, "icons"), { recursive: true });
	writeFileSync(join(OUT, name), bytes);
	return { ...icon, src: `./${name}` };
});
writeFileSync(
	join(OUT, "manifest.webmanifest"),
	`${JSON.stringify(
		{
			...{ name: "Tile Compile", short_name: "Tile Compile", id: "./", start_url: "./", scope: "./" },
			...{ display: "standalone", background_color: "#202a36", theme_color: "#202a36" },
			icons: ICONS.filter(({ purpose }) => purpose !== undefined).map(({ src, size, purpose }) => ({
				...{ src, sizes: `${size}x${size}`, type: "image/png", purpose },
			})),
		},
		null,
		"\t",
	)}\n`,
);

const files = Object.keys(metafile.outputs).map((path) => relative(OUT, resolve(ROOT, path)));
const named = (start, end) => files.filter((file) => file.startsWith(start) && file.endsWith(end));
const [script] = named("app-", ".js");
const styles = [...named("look-", ".css"), ...named("app-", ".css")];
writeFileSync(
	join(OUT, "index.html"),
	read(join(ROOT, "webapp/index.html"))
		.replace("<!-- styles -->", styles.map((file) => `<link rel="stylesheet" href="./${file}">`).join("\n\t\t"))
		.replace("<!-- icons -->", `<link rel="apple-touch-icon" href="${ICONS.at(-1).src}">`)
		.replace("<!-- scripts -->", `<script type="module" src="./${script}"></script>`),
);

/** The packages something was taken from, with the folder each lies in. */
const packages = new Map();
for (const input of Object.keys(metafile.inputs)) {
	const inside = /^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(input);
	if (inside !== null) packages.set(inside[2], join(ROOT, inside[1]));
}
const notices = [...packages]
	.sort(([a], [b]) => (a < b ? -1 : 1))
	.map(([name, dir]) => {
		const { version, license, author } = JSON.parse(read(join(dir, "package.json")));
		if (!license) throw new Error(`${name} names no license`);
		const texts = readdirSync(dir, { recursive: true, encoding: "utf8" })
			.filter(
				(file) =>
					!file.startsWith("node_modules") &&
					statSync(join(dir, file)).isFile() &&
					/(^|\/)(licen[cs]e|notice|third.party.notices)(\.\w+)?$/i.test(file),
			)
			.concat(name.endsWith("elanor-fonts") ? fontLicenses(dir) : [])
			.sort();
		const who = typeof author === "string" ? author : (author?.name ?? "");
		const said =
			texts.length > 0
				? texts.map((file) => read(join(dir, file)).trim()).join("\n\n")
				: general(name, license, who);
		return `${"=".repeat(80)}\n${name} ${version}, ${license}\n${"=".repeat(80)}\n\n${said}\n`;
	});
function fontLicenses(dir) {
	const used = ["niphra-sans", "niphra-arabic", "niphra-mono"];
	return readdirSync(join(dir, "licenses"))
		.filter((file) => used.includes(basename(file, ".txt")))
		.map((file) => `licenses/${file}`);
}
/** Some packages name their license and bring no text of it. */
function general(name, license, who) {
	if (license !== "MIT") throw new Error(`${name} brings no text of its ${license} license`);
	const mit = read(join(ROOT, "LICENSE")).split("\n").slice(4).join("\n").trim();
	return `The package brings no license text of its own${who === "" ? "" : ` (author: ${who})`}; it names the MIT License:\n\n${mit}`;
}
writeFileSync(
	join(OUT, "LICENSES.txt"),
	`Tile Compile, web interface ${manifest.version}\n\n${read(join(ROOT, "LICENSE")).trim()}\n\nIt contains the packages below.\n\n${notices.join("\n")}`,
);
const size = (ends) =>
	Object.entries(metafile.outputs)
		.filter(([path]) => path.endsWith(ends))
		.reduce((sum, [, { bytes }]) => sum + bytes, 0);
console.log(
	`${relative(process.cwd(), OUT) || OUT}: ${Math.round(size(".js") / 1000)} kB script, ${Math.round(size(".css") / 1000)} kB styles, ${packages.size} packages`,
);
