import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
export const platformJobs = [
  [
    "desktop (ubuntu-latest)",
    "Packaged app smoke (Linux)",
    "Installed app smoke (Linux)",
  ],
  [
    "desktop (windows-latest)",
    "Packaged app smoke (macOS and Windows)",
    "Installed app smoke (macOS and Windows)",
  ],
  [
    "desktop (macos-latest)",
    "Packaged app smoke (macOS and Windows)",
    "Installed app smoke (macOS and Windows)",
  ],
];
export function validateReleaseRun(run, jobs, workflowId, repository) {
  assert.equal(
    run.repository?.full_name,
    repository,
    "Build repository mismatch.",
  );
  assert.equal(
    run.head_repository?.full_name,
    repository,
    "Fork builds cannot be released.",
  );
  assert.equal(
    run.workflow_id,
    workflowId,
    "Use a Verify and package workflow run.",
  );
  assert.equal(
    run.head_branch,
    "main",
    "Only main-branch builds can be released.",
  );
  assert.ok(
    ["push", "workflow_dispatch"].includes(run.event),
    "PR builds cannot be released.",
  );
  assert.equal(run.status, "completed", "The build must finish first.");
  assert.equal(run.conclusion, "success", "The complete build must pass.");
  assert.match(
    run.head_sha,
    /^[a-f\d]{40}$/i,
    "The build must identify an exact Git commit.",
  );
  for (const [name, ...checks] of platformJobs) {
    const matches = jobs.filter((j) => j.name === name);
    assert.equal(matches.length, 1, `Expected one ${name} job.`);
    assert.equal(matches[0].conclusion, "success", `${name} must pass.`);
    for (const check of checks)
      assert.ok(
        matches[0].steps?.some(
          (s) => s.name === check && s.conclusion === "success",
        ),
        `${name} has no successful ${check} check.`,
      );
  }
  return run.head_sha;
}
export function releaseFiles(version) {
  assert.match(
    version,
    /^\d+\.\d+\.\d+-alpha\.\d+$/,
    "This workflow publishes versioned alphas only.",
  );
  return {
    "openplan-studio-macOS": [
      `OpenPlan Studio-${version}-arm64-mac.zip`,
      `OpenPlan Studio-${version}-arm64.dmg`,
    ],
    "openplan-studio-Windows": [
      `OpenPlan Studio ${version}.exe`,
      `OpenPlan Studio Setup ${version}.exe`,
    ],
    "openplan-studio-Linux": [
      `OpenPlan Studio-${version}.AppImage`,
      `openplan-studio_${version}_amd64.deb`,
    ],
  };
}
export function verifyReleaseAssets(assets, checksums) {
  assert.equal(assets.length, checksums.size, "Release asset count mismatch.");
  assert.equal(
    new Set(assets.map((a) => a.name)).size,
    assets.length,
    "Duplicate release assets.",
  );
  for (const asset of assets) {
    assert.ok(
      checksums.has(asset.name),
      `Unexpected release asset: ${asset.name}`,
    );
    assert.equal(
      asset.state,
      "uploaded",
      `${asset.name} is not fully uploaded.`,
    );
    assert.equal(
      asset.digest,
      "sha256:" + checksums.get(asset.name),
      `${asset.name} digest mismatch.`,
    );
  }
}

// Own only a fresh system-temporary directory, including early returns and errors.
export async function withReleaseStaging(task) {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "openplan-studio-release-"),
  );
  try {
    return await task(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}
