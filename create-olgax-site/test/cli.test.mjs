import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const binPath = join(rootDir, "bin", "index.mjs");

describe("create-olgax-site CLI", () => {
  it("prints help and exits 0 without creating a 'help' directory on --help", () => {
    const res = spawnSync(process.execPath, [binPath, "--help"], {
      cwd: rootDir,
      encoding: "utf8",
    });
    assert.equal(res.status, 0);
    assert.match(res.stdout, /Usage: npx create-olgax-site/);
    assert.equal(existsSync(join(rootDir, "help")), false);
  });

  it("prints package version on --version", () => {
    const pkg = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8"));
    const res = spawnSync(process.execPath, [binPath, "--version"], {
      cwd: rootDir,
      encoding: "utf8",
    });
    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim(), pkg.version);
  });

  it("rejects unknown flags with exit code 1", () => {
    const res = spawnSync(process.execPath, [binPath, "--unknown-flag"], {
      cwd: rootDir,
      encoding: "utf8",
    });
    assert.equal(res.status, 1);
    assert.match(res.stderr, /Unknown option: --unknown-flag/);
  });

  it("ships pnpm-workspace.yaml with allowBuilds for esbuild", () => {
    const wsPath = join(rootDir, "template", "pnpm-workspace.yaml");
    assert.equal(existsSync(wsPath), true);
    const content = readFileSync(wsPath, "utf8");
    assert.match(content, /allowBuilds:/);
    assert.match(content, /esbuild:\s*true/);
  });

  it("keeps template Olgax dependency versions aligned and GraphQL compatible", () => {
    const template = JSON.parse(readFileSync(join(rootDir, "template", "package.json"), "utf8"));
    const packagePaths = {
      "@olgax.com/components": join(rootDir, "..", "packages", "components", "package.json"),
      "@olgax.com/datasource": join(rootDir, "..", "packages", "datasource", "package.json"),
      "@olgax.com/payload-preset": join(rootDir, "..", "packages", "payload-preset", "package.json"),
      "@olgax.com/sdk": join(rootDir, "..", "packages", "sdk", "package.json"),
    };

    for (const [name, packagePath] of Object.entries(packagePaths)) {
      const publishedPackage = JSON.parse(readFileSync(packagePath, "utf8"));
      assert.equal(
        template.dependencies[name],
        `^${publishedPackage.version.split(".").slice(0, 2).join(".")}.0`,
        `${name} template range must track the matching package's major/minor release`,
      );
    }

    assert.equal(template.dependencies.graphql, "^16.8.1");
  });
});
