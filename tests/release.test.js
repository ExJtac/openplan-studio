import { describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  platformJobs,
  releaseFiles,
  validateReleaseRun,
  verifyReleaseAssets,
  withReleaseStaging,
} from "../scripts/release-contract.mjs";

const repository = "ExJtac/openplan-studio";
function fixture() {
  return {
    run: {
      repository: { full_name: repository },
      head_repository: { full_name: repository },
      workflow_id: 123,
      head_branch: "main",
      event: "push",
      status: "completed",
      conclusion: "success",
      head_sha: "a".repeat(40),
    },
    jobs: platformJobs.map(([name, ...checks]) => ({
      name,
      conclusion: "success",
      steps: checks.map((name) => ({ name, conclusion: "success" })),
    })),
  };
}
describe("release eligibility", () => {
  it("accepts the exact successful build with packaged and installed checks on every OS", () => {
    const { run, jobs } = fixture();
    expect(validateReleaseRun(run, jobs, 123, repository)).toBe(run.head_sha);
    run.event = "workflow_dispatch";
    expect(validateReleaseRun(run, jobs, 123, repository)).toBe(run.head_sha);
  });
  it.each([
    { repository: { full_name: "other/project" } },
    { head_repository: { full_name: "fork/project" } },
    { workflow_id: 456 },
    { head_branch: "feature" },
    { event: "pull_request" },
    { status: "in_progress" },
    { conclusion: "failure" },
    { head_sha: "main" },
  ])("rejects ineligible run facts %j", (patch) => {
    const { run, jobs } = fixture();
    expect(() =>
      validateReleaseRun({ ...run, ...patch }, jobs, 123, repository),
    ).toThrow();
  });
  it("requires each platform and its successful packaged and installed app steps", () => {
    for (let i = 0; i < platformJobs.length; i++) {
      for (const change of [
        (j) => j.splice(i, 1),
        (j) => j.push(j[i]),
        (j) => {
          j[i].conclusion = "failure";
        },
        (j) => {
          j[i].steps = [];
        },
        (j) => {
          j[i].steps[0].conclusion = "skipped";
        },
        (j) => {
          j[i].steps[1].conclusion = "skipped";
        },
        (j) => {
          j[i].steps[1].conclusion = "failure";
        },
        (j) => {
          j[i].steps.pop();
        },
      ]) {
        const { run, jobs } = fixture();
        change(jobs);
        expect(() => validateReleaseRun(run, jobs, 123, repository)).toThrow();
      }
    }
  });
});
describe("release asset verification", () => {
  it("admits only versioned alphas with all six expected desktop downloads", () => {
    expect(Object.values(releaseFiles("0.3.0-alpha.2")).flat()).toEqual([
      "OpenPlan Studio-0.3.0-alpha.2-arm64-mac.zip",
      "OpenPlan Studio-0.3.0-alpha.2-arm64.dmg",
      "OpenPlan Studio 0.3.0-alpha.2.exe",
      "OpenPlan Studio Setup 0.3.0-alpha.2.exe",
      "OpenPlan Studio-0.3.0-alpha.2.AppImage",
      "openplan-studio_0.3.0-alpha.2_amd64.deb",
    ]);
    for (const version of [
      "1.0.0",
      "latest",
      "../0.3.0-alpha.2",
      "0.3.0-beta.1",
    ])
      expect(() => releaseFiles(version)).toThrow();
  });
  it("requires the complete asset set, uploaded state and exact digests", () => {
    const hashes = new Map([
      ["app.zip", "a".repeat(64)],
      ["SHA256SUMS.txt", "b".repeat(64)],
    ]);
    const assets = [...hashes].map(([name, hash]) => ({
      name,
      digest: "sha256:" + hash,
      state: "uploaded",
    }));
    expect(() => verifyReleaseAssets(assets, hashes)).not.toThrow();
    for (const changed of [
      assets.slice(1),
      [...assets, assets[0]],
      [assets[0], assets[0]],
      [{ ...assets[0], name: "foreign.zip" }, assets[1]],
      [{ ...assets[0], state: "new" }, assets[1]],
      [{ ...assets[0], digest: "sha256:changed" }, assets[1]],
    ])
      expect(() => verifyReleaseAssets(changed, hashes)).toThrow();
  });
});

describe("release staging ownership", () => {
  it.each([false, true])(
    "removes only its temporary staging after failure=%s",
    async (fail) => {
      const unrelated = await fs.mkdtemp(
        path.join(os.tmpdir(), "openplan-studio-staging-test-"),
      );
      const sentinel = path.join(unrelated, "preserve.txt");
      let staged;
      try {
        await fs.writeFile(sentinel, "unrelated data");
        const operation = withReleaseStaging(async (root) => {
          staged = root;
          expect(path.dirname(root)).toBe(os.tmpdir());
          const relative = path.relative(process.cwd(), root);
          // Windows can place the checkout and system temporary folder on different drives.
          expect(
            path.isAbsolute(relative) ||
              relative === ".." ||
              relative.startsWith(".." + path.sep),
          ).toBe(true);
          await fs.mkdir(path.join(root, "download"));
          await fs.writeFile(
            path.join(root, "download", "asset.zip"),
            "partial artifact",
          );
          if (fail) throw new Error("download failed");
          return "already published";
        });
        if (fail) await expect(operation).rejects.toThrow("download failed");
        else await expect(operation).resolves.toBe("already published");
        await expect(fs.stat(staged)).rejects.toMatchObject({ code: "ENOENT" });
        expect(await fs.readFile(sentinel, "utf8")).toBe("unrelated data");
      } finally {
        await fs.rm(unrelated, { recursive: true, force: true });
      }
    },
  );
});
