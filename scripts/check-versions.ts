#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { root: { type: "string" } } });
const root = resolve(values.root ?? join(import.meta.dirname, ".."));

const read = (path: string) =>
  JSON.parse(readFileSync(join(root, path), "utf8")) as Record<string, unknown>;

const pluginPath = ".claude-plugin/plugin.json";
const rootVersion = read("package.json").version;
const errors: string[] = [];

for (const [path, version] of [
  [pluginPath, read(pluginPath).version],
  [".release-please-manifest.json", read(".release-please-manifest.json")["."]],
] as const) {
  if (version !== rootVersion) {
    errors.push(
      `${path} has version ${String(version)}, package.json has ${String(rootVersion)}`,
    );
  }
}

const config = read("release-please-config.json") as {
  packages?: {
    "."?: {
      "extra-files"?: { type?: string; path?: string; jsonpath?: string }[];
    };
  };
};
const listed = config.packages?.["."]?.["extra-files"]?.some(
  (file) =>
    file.type === "json" &&
    file.path === pluginPath &&
    file.jsonpath === "$.version",
);
if (!listed) {
  errors.push(
    `release-please-config.json does not list ${pluginPath} with jsonpath $.version`,
  );
}

const scripts = read("package.json").scripts as Record<string, string>;
const formatterConfigs = [
  ["fmt", scripts.fmt],
  ["fmt:check", scripts["fmt:check"]],
  ["prek.toml", readFileSync(join(root, "prek.toml"), "utf8")],
] as const;
const rewritten = [
  ".release-please-manifest.json",
  ...(config.packages?.["."]?.["extra-files"] ?? []).flatMap(
    (file) => file.path ?? [],
  ),
];
for (const path of rewritten) {
  for (const [name, text] of formatterConfigs) {
    if (!text?.includes(`!${path}`)) {
      errors.push(`${name} does not exclude ${path}`);
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`versions in sync at ${String(rootVersion)}`);
