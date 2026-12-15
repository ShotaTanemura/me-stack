import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SCRIPT = join(import.meta.dirname, "check-versions.ts");
const roots: string[] = [];

const config = (...extraFiles: object[]) => ({
  packages: { ".": { "extra-files": extraFiles } },
});
const pluginEntry = {
  type: "json",
  path: ".claude-plugin/plugin.json",
  jsonpath: "$.version",
};

const fmtGlobs = "!.claude-plugin/plugin.json !.release-please-manifest.json";

function makeRepo(overrides: Record<string, unknown> = {}): string {
  const files: Record<string, unknown> = {
    "package.json": {
      version: "0.1.0",
      scripts: {
        fmt: `bun fmt ${fmtGlobs}`,
        "fmt:check": `bun fmt --check ${fmtGlobs}`,
      },
    },
    ".claude-plugin/plugin.json": { version: "0.1.0" },
    ".release-please-manifest.json": { ".": "0.1.0" },
    "release-please-config.json": config(pluginEntry),
    "prek.toml": `entry = "bun fmt --staged ${fmtGlobs}"\n`,
    ...overrides,
  };
  const root = mkdtempSync(join(tmpdir(), "check-versions-"));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(
      join(root, path),
      typeof content === "string" ? content : JSON.stringify(content),
    );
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

  it("fails when plugin.json has no version", () => {
    const result = check(makeRepo({ ".claude-plugin/plugin.json": {} }));
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      ".claude-plugin/plugin.json has version undefined, package.json has 0.1.0\n",
    );
  });

  it("fails when the release manifest drifts from package.json", () => {
    const result = check(
      makeRepo({ ".release-please-manifest.json": { ".": "0.3.0" } }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      ".release-please-manifest.json has version 0.3.0, package.json has 0.1.0\n",
    );
  });

  it("fails when the plugin.json entry is not the json updater", () => {
    const result = check(
      makeRepo({
        "release-please-config.json": config({
          ...pluginEntry,
          type: "generic",
        }),
      }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      "release-please-config.json does not list .claude-plugin/plugin.json with jsonpath $.version\n",
    );
  });

  it("fails when the plugin.json entry points at another field", () => {
    const result = check(
      makeRepo({
        "release-please-config.json": config({
          ...pluginEntry,
          jsonpath: "$.name",
        }),
      }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      "release-please-config.json does not list .claude-plugin/plugin.json with jsonpath $.version\n",
    );
  });

  it("fails when the config leaves plugin.json out of extra-files", () => {
    const result = check(makeRepo({ "release-please-config.json": config() }));
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      "release-please-config.json does not list .claude-plugin/plugin.json with jsonpath $.version\n",
    );
  });

  it("fails when fmt:check does not exclude the release manifest", () => {
    const result = check(
      makeRepo({
        "package.json": {
          version: "0.1.0",
          scripts: {
            fmt: `bun fmt ${fmtGlobs}`,
            "fmt:check": "bun fmt --check !.claude-plugin/plugin.json",
          },
        },
      }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      "fmt:check does not exclude .release-please-manifest.json\n",
    );
  });

  it("fails when the prek formatter hook does not exclude the release manifest", () => {
    const result = check(
      makeRepo({
        "prek.toml": 'entry = "bun fmt --staged !.claude-plugin/plugin.json"\n',
      }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      "prek.toml does not exclude .release-please-manifest.json\n",
    );
  });

  it("fails for a rewritten file that is only named in extra-files", () => {
    const result = check(
      makeRepo({
        "release-please-config.json": config(pluginEntry, {
          type: "json",
          path: "extra/other.json",
          jsonpath: "$.version",
        }),
      }),
    );
    expect(result.code).toBe(1);
    expect(result.err).toBe(
      [
        "fmt does not exclude extra/other.json",
        "fmt:check does not exclude extra/other.json",
        "prek.toml does not exclude extra/other.json",
        "",
      ].join("\n"),
    );
  });
});
