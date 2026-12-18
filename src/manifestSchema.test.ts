import { describe, expect, it } from "vitest";

import type { PluginManifest } from "./manifest";
import {
  formatManifestErrors,
  parseManifest,
  safeParseManifest,
} from "./manifestSchema";
import { testManifest } from "./testing";

const validManifest = testManifest({
  name: "CSV Viewer",
  permissions: ["files.read", "files.write"],
  contributes: {
    views: [{ match: "**/*.csv", entry: "dist/index.html" }],
  },
});

const clone = (): PluginManifest => structuredClone(validManifest);

describe("parseManifest", () => {
  it("accepts a valid manifest and returns it typed", () => {
    const manifest = parseManifest(validManifest);
    expect(manifest.contributes.views).toHaveLength(1);
  });

  it("reads a legacy integer manifestVersion as MAJOR.0", () => {
    expect(parseManifest({ ...clone(), manifestVersion: 3 }).manifestVersion).toBe(
      "3.0"
    );
  });

  it("accepts an app built for 3.2, which ctx.setTitle needs", () => {
    expect(parseManifest({ ...clone(), manifestVersion: "3.2" }).manifestVersion).toBe(
      "3.2"
    );
  });

  it("defaults an omitted network_permissions to an empty array", () => {
    const { network_permissions: _omitted, ...bare } = clone();
    expect(parseManifest(bare).network_permissions).toEqual([]);
  });

  it("reads server modules, and defaults an omitted list to none", () => {
    const withServers = {
      ...clone(),
      contributes: { views: [], servers: ["src/cards.server.ts"] },
    };
    expect(parseManifest(withServers).contributes.servers).toEqual([
      "src/cards.server.ts",
    ]);
    expect(parseManifest(clone()).contributes.servers).toEqual([]);
    for (const path of ["", "src/cards.server"]) {
      const invalid = { ...clone(), contributes: { views: [], servers: [path] } };
      expect(safeParseManifest(invalid).success).toBe(false);
    }
  });

  it("defaults an omitted permissions to an empty array", () => {
    const { permissions: _omitted, ...bare } = clone();
    expect(parseManifest(bare).permissions).toEqual([]);
  });

  it("accepts exact and wildcard https origins in network_permissions", () => {
    const manifest = clone();
    manifest.network_permissions = [
      "https://api.example.com",
      "https://*.example.com",
      "https://localhost:8443",
    ];
    expect(() => parseManifest(manifest)).not.toThrow();
  });
});

describe("safeParseManifest", () => {
  const expectErrorContaining = (input: unknown, needle: string) => {
    const result = safeParseManifest(input);
    expect(result.success).toBe(false);
    if (result.success) return;
    const message = formatManifestErrors(result.error).join("\n");
    expect(message).toContain(needle);
  };

  it("accepts any id, or none from 3.4", () => {
    const { id: _id, ...withoutId } = clone();
    expect(() => parseManifest(withoutId)).not.toThrow();
    expect(() => parseManifest({ ...clone(), id: "CSV Viewer" })).not.toThrow();
  });

  // Older hosts still require it, so leaving it out declares a version they refuse.
  it("requires an id before 3.4", () => {
    const { id: _id, ...withoutId } = clone();
    expectErrorContaining(
      { ...withoutId, manifestVersion: "3.3" },
      "id: is required before manifestVersion 3.4"
    );
  });

  it("accepts secrets named in capitals, and defaults them to none", () => {
    const secrets = {
      OPENAI_API_KEY: { description: "Writes summaries" },
      GCP_SA_2: {},
    };
    expect(parseManifest({ ...clone(), secrets }).secrets).toEqual(secrets);
    expect(parseManifest(clone()).secrets).toEqual({});
  });

  it.each(["openai-key", "2ND_KEY", "_KEY"])("rejects a secret named %s", (name) => {
    expectErrorContaining({ ...clone(), secrets: { [name]: {} } }, `secrets.${name}`);
  });

  it("rejects a secret's value, which everyone with the app would get", () => {
    expectErrorContaining(
      { ...clone(), secrets: { API_KEY: { value: "sk-123" } } },
      "secrets.API_KEY"
    );
  });

  it("requires 3.5 for secrets", () => {
    expectErrorContaining(
      { ...clone(), manifestVersion: "3.4", secrets: { API_KEY: {} } },
      "secrets: need manifestVersion 3.5 or newer"
    );
  });

  it("rejects a missing manifestVersion", () => {
    const { manifestVersion: _omitted, ...bare } = clone();
    expectErrorContaining(bare, "manifestVersion");
  });

  it("rejects another major", () => {
    expectErrorContaining({ ...clone(), manifestVersion: "1.2" }, "manifestVersion");
  });

  it("rejects a minor newer than the SDK's", () => {
    expectErrorContaining({ ...clone(), manifestVersion: "3.6" }, "manifestVersion");
  });

  it("rejects a decimal number", () => {
    expectErrorContaining({ ...clone(), manifestVersion: 2.1 }, "manifestVersion");
  });

  it("rejects a non-semver version", () => {
    expectErrorContaining({ ...clone(), version: "v1" }, "semantic version");
  });

  it("accepts the multiplayer permission", () => {
    expect(
      parseManifest({ ...clone(), permissions: ["multiplayer"] }).permissions
    ).toEqual(["multiplayer"]);
  });

  it("rejects an unknown permission", () => {
    expectErrorContaining({ ...clone(), permissions: ["files.delete"] }, "permissions");
  });

  it("rejects a non-https network origin", () => {
    expectErrorContaining(
      { ...clone(), network_permissions: ["http://insecure.example.com"] },
      "https origin"
    );
  });

  it("rejects a network entry that is an origin with a path", () => {
    expectErrorContaining(
      { ...clone(), network_permissions: ["https://api.example.com/v1"] },
      "https origin"
    );
  });

  it("rejects a network entry carrying CSP metacharacters", () => {
    expectErrorContaining(
      { ...clone(), network_permissions: ["https://a.com;img-src *"] },
      "https origin"
    );
  });

  it("rejects an invalid view match pattern with the matcher's own message", () => {
    const manifest = clone();
    manifest.contributes.views[0].match = "../escape";
    expectErrorContaining(manifest, "'..'");
  });

  it("rejects a folder match pattern — only files open views", () => {
    for (const match of ["./", "assets/**/"]) {
      const manifest = clone();
      manifest.contributes.views[0].match = match;
      expectErrorContaining(manifest, "trailing '/'");
    }
  });

  // Two patterns pointing at one entry module are one mounted view in the host, so this
  // is a supported shape rather than a duplicate.
  it("accepts several views sharing an entry module", () => {
    const manifest = clone();
    manifest.contributes.views.push({ match: "**/*.tsv", entry: "dist/index.html" });
    expect(() => parseManifest(manifest)).not.toThrow();
  });

  it("accepts exact-versioned dependencies, including scoped and deep-import roots", () => {
    const manifest = clone();
    manifest.dependencies = {
      react: "19.2.0",
      "react-dom": "19.2.0",
      "@scope/pkg": "1.0.0-beta.1",
    };
    expect(() => parseManifest(manifest)).not.toThrow();
  });

  it("defaults dependencies to an empty object when omitted", () => {
    const result = parseManifest(clone());
    expect(result.dependencies).toEqual({});
  });

  it("rejects a dependency version range", () => {
    expectErrorContaining(
      { ...clone(), dependencies: { react: "^19.0.0" } },
      "exact semantic version"
    );
  });

  it("rejects a dependency keyed by a deep import path", () => {
    expectErrorContaining(
      { ...clone(), dependencies: { "react-dom/client": "19.2.0" } },
      "npm package name"
    );
  });

  it("accepts a home view contribution", () => {
    const manifest = clone();
    manifest.contributes.home = { entry: "src/home.tsx", title: "Board" };
    expect(() => parseManifest(manifest)).not.toThrow();
  });

  it("accepts a home-only manifest, defaulting views to an empty array", () => {
    const manifest = clone();
    const result = parseManifest({
      ...manifest,
      contributes: { home: { entry: "src/home.tsx" } },
    });
    expect(result.contributes.views).toEqual([]);
    expect(result.contributes.home?.entry).toBe("src/home.tsx");
  });

  it("rejects a home view with an empty entry", () => {
    const manifest = clone();
    manifest.contributes.home = { entry: "" };
    expectErrorContaining(manifest, "contributes.home.entry");
  });

  it("reports the path of the failing field", () => {
    const result = safeParseManifest({ ...clone(), name: "" });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(formatManifestErrors(result.error).join("\n")).toContain("name:");
  });
});

describe("widgets", () => {
  const ticket = {
    id: "ticket",
    entry: "src/ticket.tsx",
    title: "Ticket",
    description: "A ticket's title, status and assignee",
    args: { id: { type: "string", description: "The ticket's ID, like LIG-123" } },
  };
  const withWidgets = (widgets: unknown[], manifestVersion = "3.3") => ({
    ...clone(),
    manifestVersion,
    contributes: { views: [], widgets },
  });
  const errorsOf = (input: unknown) => {
    const result = safeParseManifest(input);
    return result.success ? [] : formatManifestErrors(result.error);
  };

  it("reads declared widgets and defaults an omitted list to none", () => {
    expect(parseManifest(withWidgets([ticket])).contributes.widgets).toEqual([ticket]);
    expect(parseManifest(clone()).contributes.widgets).toEqual([]);
  });

  it("defaults a widget's omitted args to none", () => {
    const { args: _omitted, ...bare } = ticket;
    expect(parseManifest(withWidgets([bare])).contributes.widgets?.[0]?.args).toEqual(
      {}
    );
  });

  it("refuses two widgets with the same ID, naming it", () => {
    expect(errorsOf(withWidgets([ticket, ticket]))).toEqual([
      'contributes.widgets.1.id: a widget with the ID "ticket" is already declared',
    ]);
  });

  it("refuses widgets below manifest version 3.3", () => {
    expect(errorsOf(withWidgets([ticket], "3.2"))).toEqual([
      "contributes.widgets: widgets need manifestVersion 3.3 or newer",
    ]);
  });

  it("refuses an argument whose type is a group of values", () => {
    const nested = { ...ticket, args: { id: { type: "object", description: "x" } } };
    expect(safeParseManifest(withWidgets([nested])).success).toBe(false);
  });

  it("refuses an enum without values, and values on anything else", () => {
    for (const arg of [
      { type: "enum", description: "x" },
      { type: "string", values: ["a"], description: "x" },
    ]) {
      expect(
        safeParseManifest(withWidgets([{ ...ticket, args: { a: arg } }])).success
      ).toBe(false);
    }
  });

  it("refuses a default that doesn't fit its type", () => {
    const args = { count: { type: "number", default: "many", description: "x" } };
    expect(errorsOf(withWidgets([{ ...ticket, args }]))).toEqual([
      "contributes.widgets.0.args.count.default: must be a valid number",
    ]);
  });

  it("refuses IDs and argument names that aren't safe in an address", () => {
    expect(
      safeParseManifest(withWidgets([{ ...ticket, id: "my ticket" }])).success
    ).toBe(false);
    const args = { "a&b": { type: "string", description: "x" } };
    expect(safeParseManifest(withWidgets([{ ...ticket, args }])).success).toBe(false);
  });

  it("refuses an argument named widget, which an address keeps for the widget's ID", () => {
    const args = { widget: { type: "string", description: "x" } };
    expect(errorsOf(withWidgets([{ ...ticket, args }]))).toEqual([
      "contributes.widgets.0.args.widget: is reserved for the widget's ID",
    ]);
  });
});
