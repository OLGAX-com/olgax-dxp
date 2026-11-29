import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const demoDir = resolve(process.env.OLGAX_DEMO_DIR ?? resolve(rootDir, "apps/demo"));
const templateDir = resolve(process.env.OLGAX_TEMPLATE_DIR ?? resolve(rootDir, "create-olgax-site/template"));

const ignoreNames = new Set([
  ".turbo",
  ".next",
  "node_modules",
  "payload-types.ts",
  "payload.db",
  "payload.e2e.db",
  "test-results",
  "playwright.config.ts",
  "package.json",
  "README.md",
]);

const ignoreRelativePrefixes = ["e2e/"];

function walk(directory, prefix = "") {
  const output = [];
  for (const entry of readdirSync(directory)) {
    const absolute = resolve(directory, entry);
    const relativePath = `${prefix}${entry}`;
    if (ignoreNames.has(entry) || ignoreRelativePrefixes.some((prefixToIgnore) => relativePath.startsWith(prefixToIgnore))) {
      continue;
    }
    if (statSync(absolute).isDirectory()) {
      output.push(...walk(absolute, `${relativePath}/`));
    } else {
      output.push(relativePath.replaceAll("\\", "/"));
    }
  }
  return output;
}

const demoFiles = new Set(walk(demoDir));
const templateFiles = new Set(walk(templateDir));
const shared = [...demoFiles].filter((path) => templateFiles.has(path)).sort();
const mismatches = [];

for (const path of shared) {
  const demoPath = resolve(demoDir, path);
  const templatePath = resolve(templateDir, path);
  if (!existsSync(demoPath) || !existsSync(templatePath)) continue;

  const demoText = readFileSync(demoPath, "utf8").replace(/\r\n/g, "\n");
  const templateText = readFileSync(templatePath, "utf8").replace(/\r\n/g, "\n");
  if (demoText !== templateText) mismatches.push(path);
}

if (mismatches.length) {
  console.error("Demo/template sync drift detected:");
  for (const path of mismatches) console.error(`  ${path}`);
  process.exit(1);
}

console.log(`Demo/template sync check passed (${shared.length} shared files).`);
