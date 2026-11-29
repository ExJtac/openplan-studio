import { expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  artifactPaths,
  ensureArtifacts,
  cleanArtifacts,
} from "./artifacts.cjs";

function fixture(test) {
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "openplan-artifact-test-"),
  );
  try {
    const project = path.join(temporary, "checkout");
    fs.mkdirSync(project);
    return test(project, temporary);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}
it("shares external artifacts across commands and cleans only the owned directory", () =>
  fixture((project, temporary) => {
    const source = path.join(project, "source.txt");
    fs.writeFileSync(source, "source stays");
    const paths = ensureArtifacts(artifactPaths(project, temporary));
    expect(ensureArtifacts(artifactPaths(project, temporary))).toEqual(paths);
    fs.mkdirSync(paths.dist);
    fs.writeFileSync(path.join(paths.dist, "index.html"), "generated");
    const other = path.join(temporary, "other-checkout");
    fs.mkdirSync(other);
    const sibling = ensureArtifacts(artifactPaths(other, temporary));
    expect(sibling.root).not.toBe(paths.root);
    cleanArtifacts(paths);
    cleanArtifacts(paths);
    expect(fs.existsSync(paths.root)).toBe(false);
    expect(fs.readFileSync(source, "utf8")).toBe("source stays");
    expect(fs.existsSync(sibling.root)).toBe(true);
    cleanArtifacts(sibling);
  }));
it("preserves pre-existing files without matching artifact ownership", () =>
  fixture((project, temporary) => {
    const paths = artifactPaths(project, temporary);
    fs.mkdirSync(paths.root);
    const preserved = path.join(paths.root, "preserve.txt");
    fs.writeFileSync(preserved, "not ours");
    expect(() => ensureArtifacts(paths)).toThrow();
    expect(() => cleanArtifacts(paths)).toThrow();
    fs.writeFileSync(
      path.join(paths.root, ".openplan-artifacts.json"),
      JSON.stringify({
        kind: "openplan-generated-artifacts-v1",
        project: temporary,
      }),
    );
    expect(() => ensureArtifacts(paths)).toThrow(/ownership/);
    expect(() => cleanArtifacts(paths)).toThrow(/ownership/);
    expect(fs.readFileSync(preserved, "utf8")).toBe("not ours");
  }));
it("rejects temporary output inside the source checkout", () =>
  fixture((project) => {
    const nested = path.join(project, "tmp");
    fs.mkdirSync(nested);
    expect(() => artifactPaths(project, project)).toThrow(
      /outside the checkout/,
    );
    expect(() => artifactPaths(project, nested)).toThrow(
      /outside the checkout/,
    );
  }));
