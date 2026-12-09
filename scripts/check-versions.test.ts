import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SCRIPT = join(import.meta.dirname, "check-versions.ts");
const repoRoot = join(import.meta.dirname, "..");
const roots: string[] = [];

const config = (...extraFiles: object[]) => ({
  packages: { ".": { "extra-files": extraFiles } },
});
const pluginEntry = {
  type: "json",
  path: ".claude-plugin/plugin.json",
  jsonpath: "$.version",
};

function makeRepo(overrides: Record<string, unknown> = {}): string {
  const files: Record<string, unknown> = {
    "package.json": { version: "0.1.0" },
    ".claude-plugin/plugin.json": { version: "0.1.0" },
    ".claude-plugin/marketplace.json": { plugins: [{ name: "me-stack" }] },
    ".release-please-manifest.json": { ".": "0.1.0" },
    "release-please-config.json": config(pluginEntry),
    ...overrides,
  };
  const root = mkdtempSync(join(tmpdir(), "check-versions-"));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  }
  return root;
}

function check(root: string) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, "--root", root], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: result.exitCode,
    out: result.stdout.toString(),
    err: result.stderr.toString(),
  };
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("check-versions", () => {
  it("passes on this repository", () => {
    expect(check(repoRoot).code).toBe(0);
  });

  it("passes when every version agrees", () => {
    const result = check(makeRepo());
    expect(result.code).toBe(0);
    expect(result.out).toBe("versions in sync at 0.1.0\n");
  });

  it("fails when plugin.json drifts from package.json", () => {
    const result = check(
      makeRepo({ ".claude-plugin/plugin.json": { version: "0.2.0" } }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      ".claude-plugin/plugin.json has version 0.2.0, package.json has 0.1.0\n",
    );
  });

  it("fails when the release manifest drifts from package.json", () => {
    const result = check(
      makeRepo({ ".release-please-manifest.json": { ".": "0.3.0" } }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      ".release-please-manifest.json has 0.3.0, package.json has 0.1.0\n",
    );
  });

  it("fails when the config leaves plugin.json out of extra-files", () => {
    const result = check(makeRepo({ "release-please-config.json": config() }));
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      "release-please-config.json does not list .claude-plugin/plugin.json with jsonpath $.version\n",
    );
  });

  it("requires marketplace.json in the config once it carries a version", () => {
    const result = check(
      makeRepo({
        ".claude-plugin/marketplace.json": {
          plugins: [{ name: "me-stack", version: "0.1.0" }],
        },
      }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      "release-please-config.json does not list .claude-plugin/marketplace.json with jsonpath $.plugins[*].version\n",
    );
  });

  it("accepts a versioned marketplace.json that the config lists", () => {
    const result = check(
      makeRepo({
        ".claude-plugin/marketplace.json": {
          plugins: [{ name: "me-stack", version: "0.1.0" }],
        },
        "release-please-config.json": config(pluginEntry, {
          type: "json",
          path: ".claude-plugin/marketplace.json",
          jsonpath: "$.plugins[*].version",
        }),
      }),
    );
    expect(result.code).toBe(0);
  });
});
