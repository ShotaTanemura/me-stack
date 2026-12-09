#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { root: { type: "string" } } });
const root = resolve(values.root ?? join(import.meta.dirname, ".."));

interface Json {
  version?: unknown;
  plugins?: { version?: unknown }[];
  packages?: Record<string, { "extra-files"?: ExtraFile[] }>;
  [key: string]: unknown;
}
interface ExtraFile {
  type?: string;
  path?: string;
  jsonpath?: string;
}

const read = (path: string): Json =>
  JSON.parse(readFileSync(join(root, path), "utf8")) as Json;

const errors: string[] = [];
const rootVersion = String(read("package.json").version);

// Each file that carries a version must be listed in release-please-config.json,
// or the release PR bumps package.json and leaves that file behind.
const carriers: { path: string; jsonpath: string; versions: unknown[] }[] = [];
const plugin = read(".claude-plugin/plugin.json");
if (plugin.version !== undefined) {
  carriers.push({
    path: ".claude-plugin/plugin.json",
    jsonpath: "$.version",
    versions: [plugin.version],
  });
}
const marketplace = read(".claude-plugin/marketplace.json");
const marketplaceVersions = (marketplace.plugins ?? [])
  .map((entry) => entry.version)
  .filter((version) => version !== undefined);
if (marketplaceVersions.length > 0) {
  carriers.push({
    path: ".claude-plugin/marketplace.json",
    jsonpath: "$.plugins[*].version",
    versions: marketplaceVersions,
  });
}

for (const { path, versions } of carriers) {
  for (const version of versions) {
    if (version !== rootVersion) {
      errors.push(
        `${path} has version ${String(version)}, package.json has ${rootVersion}`,
      );
    }
  }
}

const manifestVersion = read(".release-please-manifest.json")["."];
if (manifestVersion !== rootVersion) {
  errors.push(
    `.release-please-manifest.json has ${String(manifestVersion)}, package.json has ${rootVersion}`,
  );
}

const listed = read("release-please-config.json").packages?.["."]?.[
  "extra-files"
]?.filter((file) => file.type === "json");
for (const { path, jsonpath } of carriers) {
  if (
    !listed?.some((file) => file.path === path && file.jsonpath === jsonpath)
  ) {
    errors.push(
      `release-please-config.json does not list ${path} with jsonpath ${jsonpath}`,
    );
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`versions in sync at ${rootVersion}`);
