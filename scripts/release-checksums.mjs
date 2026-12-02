import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PLUGIN_ARTIFACTS, sha256 } from "./plugin-artifacts.mjs";

const [directory, output] = process.argv.slice(2);
if (!directory || !output || process.argv.length !== 4) {
	throw new Error("Usage: node scripts/release-checksums.mjs <asset-directory> <checksum-file>");
}

const entries = await Promise.all(
	PLUGIN_ARTIFACTS.map(async (name) => [name, sha256(await readFile(join(directory, name)))]),
);
const checksums = JSON.stringify(Object.fromEntries(entries), null, 2) + "\n";
await writeFile(output, checksums);
console.log(sha256(checksums));
