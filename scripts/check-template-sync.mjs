import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname } from "node:path";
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
  "analytics.test.ts",
]);

const ignoreRelativePrefixes = ["e2e/"];

const oneSidedExceptions = new Set([
  ".env",
  "AGENTS.md",
  "CLAUDE.md",
  "LICENSE",
  "README.md",
  "gitignore",
  "next-env.d.ts",
  "pnpm-workspace.yaml",
]);

const textExtensions = new Set([
  ".css", ".js", ".json", ".mjs", ".md", ".mts", ".ts", ".tsx", ".yaml", ".yml",
]);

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
const union = [...new Set([...demoFiles, ...templateFiles])].sort();
const mismatches = [];
const missing = [];

for (const path of union) {
  if (oneSidedExceptions.has(path) || oneSidedExceptions.has(path.split("/").at(-1) ?? path)) {
    continue;
  }

  const inDemo = demoFiles.has(path);
  const inTemplate = templateFiles.has(path);
  if (inDemo !== inTemplate) {
    missing.push(`${path} (${inDemo ? "demo only" : "template only"})`);
    continue;
  }

  const demoPath = resolve(demoDir, path);
  const templatePath = resolve(templateDir, path);

  if (textExtensions.has(extname(path).toLowerCase())) {
    const demoText = readFileSync(demoPath, "utf8").replace(/\r\n/g, "\n");
    const templateText = readFileSync(templatePath, "utf8").replace(/\r\n/g, "\n");
    if (demoText !== templateText) mismatches.push(path);
  } else {
    const demoBytes = readFileSync(demoPath);
    const templateBytes = readFileSync(templatePath);
    if (!demoBytes.equals(templateBytes)) mismatches.push(path);
  }
}

if (missing.length || mismatches.length) {
  console.error("Demo/template sync drift detected:");
  for (const path of missing) console.error(`  missing counterpart: ${path}`);
  for (const path of mismatches) console.error(`  differing content: ${path}`);
  process.exit(1);
}

console.log(`Demo/template sync check passed (${union.length} compared paths).`);
