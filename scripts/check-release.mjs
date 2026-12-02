import { readFileSync, statSync } from "node:fs";

function readJson(file) {
	try {
		return JSON.parse(readFileSync(file, "utf8"));
	} catch (error) {
		throw new Error(`${file}: ${error.message}`);
	}
}

function checkRelease() {
	const { version, minAppVersion } = readJson("manifest.json");
	if (typeof version !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
		throw new Error("manifest.json: version must use x.y.z without a prefix or suffix.");
	}
	if (typeof minAppVersion !== "string" || !minAppVersion.trim()) {
		throw new Error("manifest.json: minAppVersion is required.");
	}

	const packageInfo = readJson("package.json");
	const lock = readJson("package-lock.json");
	const versions = readJson("versions.json");
	const expected = [
		["package.json version", packageInfo.version, version],
		["package-lock.json version", lock.version, version],
		['package-lock.json packages[""].version', lock.packages?.[""]?.version, version],
		[`versions.json[${version}]`, versions[version], minAppVersion],
	];
	for (const [field, actual, value] of expected) {
		if (actual !== value) {
			throw new Error(`${field}: expected ${value}, found ${actual ?? "missing"}.`);
		}
	}

	const notes = `docs/release-notes/${version}.md`;
	if (!statSync(notes, { throwIfNoEntry: false })?.isFile() || !readFileSync(notes, "utf8").trim()) {
		throw new Error(`${notes}: release notes are missing or blank.`);
	}
	return version;
}

try {
	console.log(checkRelease());
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
