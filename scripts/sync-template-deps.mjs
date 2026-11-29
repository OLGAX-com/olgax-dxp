import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

const olgaxPackages = {
  "@olgax.com/components": "packages/components/package.json",
  "@olgax.com/datasource": "packages/datasource/package.json",
  "@olgax.com/payload-preset": "packages/payload-preset/package.json",
  "@olgax.com/sdk": "packages/sdk/package.json",
};

function readJson(relativePath) {
  return JSON.parse(readFileSync(resolve(rootDir, relativePath), "utf8"));
}

const templatePath = "create-olgax-site/template/package.json";
const template = readJson(templatePath);
const expected = {};

for (const [packageName, manifestPath] of Object.entries(olgaxPackages)) {
  const manifest = readJson(manifestPath);
  const [major, minor] = manifest.version.split(".");
  expected[packageName] = `^${major}.${minor}.0`;
}

const payloadNextPath = resolve(rootDir, "apps/demo/node_modules/@payloadcms/next/package.json");
let payloadNext;
try {
  payloadNext = JSON.parse(readFileSync(payloadNextPath, "utf8"));
} catch {
  payloadNext = null;
}

const graphqlRange = payloadNext?.peerDependencies?.graphql;
if (!graphqlRange) {
  console.error("Unable to read graphql peer range from @payloadcms/next.");
  process.exit(1);
}
expected.graphql = graphqlRange;

const mismatches = [];
for (const [dependency, range] of Object.entries(expected)) {
  if (template.dependencies[dependency] !== range) {
    mismatches.push(`${dependency}: ${template.dependencies[dependency]} -> ${range}`);
  }
}

if (checkOnly) {
  if (mismatches.length > 0) {
    console.error("Template dependency drift detected:");
    for (const mismatch of mismatches) console.error(`  ${mismatch}`);
    process.exit(1);
  }
  console.log("Template dependencies are synchronized.");
  process.exit(0);
}

if (mismatches.length === 0) {
  console.log("Template dependencies are already synchronized.");
  process.exit(0);
}

for (const [dependency, range] of Object.entries(expected)) {
  template.dependencies[dependency] = range;
}
writeFileSync(resolve(rootDir, templatePath), `${JSON.stringify(template, null, 2)}\n`);
console.log("Synchronized template dependencies:");
for (const mismatch of mismatches) console.log(`  ${mismatch}`);
