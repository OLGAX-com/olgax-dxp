import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const rootDir = join(import.meta.dirname, "..");
const scriptPath = join(rootDir, "scripts", "check-template-sync.mjs");
const tempDirs = [];

function createFixture(demoText = "export const value = 1;\n", templateText = demoText) {
  const fixture = mkdtempSync(join(tmpdir(), "olgax-template-sync-"));
  tempDirs.push(fixture);
  const demo = join(fixture, "apps", "demo");
  const template = join(fixture, "create-olgax-site", "template");
  mkdirSync(demo, { recursive: true });
  mkdirSync(template, { recursive: true });
  writeFileSync(join(demo, "shared.ts"), demoText);
  writeFileSync(join(template, "shared.ts"), templateText);
  return fixture;
}

afterEach(() => {
  for (const fixture of tempDirs.splice(0)) rmSync(fixture, { recursive: true, force: true });
});

describe("demo/template sync checker", () => {
  it("passes identical shared files", () => {
    const fixture = createFixture();
    const result = spawnSync(process.execPath, [scriptPath], {
      cwd: rootDir,
      encoding: "utf8",
      env: {
        ...process.env,
        OLGAX_DEMO_DIR: join(fixture, "apps", "demo"),
        OLGAX_TEMPLATE_DIR: join(fixture, "create-olgax-site", "template"),
      },
    });
    assert.equal(result.status, 0, result.stderr);
  });

  it("fails mismatched shared files", () => {
    const fixture = createFixture("export const value = 1;\n", "export const value = 2;\n");
    const result = spawnSync(process.execPath, [scriptPath], {
      cwd: rootDir,
      encoding: "utf8",
      env: {
        ...process.env,
        OLGAX_DEMO_DIR: join(fixture, "apps", "demo"),
        OLGAX_TEMPLATE_DIR: join(fixture, "create-olgax-site", "template"),
      },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /shared\.ts/);
  });

  it("fails when a mirrored file exists in only one tree", () => {
    const fixture = mkdtempSync(join(tmpdir(), "olgax-template-sync-missing-"));
    tempDirs.push(fixture);
    const demo = join(fixture, "apps", "demo");
    const template = join(fixture, "create-olgax-site", "template");
    mkdirSync(demo, { recursive: true });
    mkdirSync(template, { recursive: true });
    writeFileSync(join(demo, "only-in-demo.ts"), "export const demo = true;\n");

    const result = spawnSync(process.execPath, [scriptPath], {
      cwd: rootDir,
      encoding: "utf8",
      env: {
        ...process.env,
        OLGAX_DEMO_DIR: demo,
        OLGAX_TEMPLATE_DIR: template,
      },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /only-in-demo\.ts/);
  });

  it("detects binary drift by raw bytes", () => {
    const fixture = mkdtempSync(join(tmpdir(), "olgax-template-sync-binary-"));
    tempDirs.push(fixture);
    const demo = join(fixture, "apps", "demo");
    const template = join(fixture, "create-olgax-site", "template");
    mkdirSync(join(demo, "app"), { recursive: true });
    mkdirSync(join(template, "app"), { recursive: true });
    writeFileSync(join(demo, "app", "favicon.ico"), Buffer.from([0x00, 0xff, 0x01]));
    mkdirSync(join(template, "app"), { recursive: true });
    writeFileSync(join(template, "app", "favicon.ico"), Buffer.from([0x00, 0xfe, 0x01]));

    const result = spawnSync(process.execPath, [scriptPath], {
      cwd: rootDir,
      encoding: "utf8",
      env: {
        ...process.env,
        OLGAX_DEMO_DIR: demo,
        OLGAX_TEMPLATE_DIR: template,
      },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /favicon\.ico/);
  });

  it("the script exits successfully in the real workspace", () => {
    const result = spawnSync(process.execPath, [scriptPath], { cwd: rootDir, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  });
});
