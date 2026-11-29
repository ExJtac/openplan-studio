import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createReadStream, openSync, closeSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import {
  validateReleaseRun,
  releaseFiles,
  verifyReleaseAssets,
  withReleaseStaging,
} from "./release-contract.mjs";
const repo = process.env.GITHUB_REPOSITORY,
  runId = process.env.RELEASE_RUN_ID;
assert.match(repo ?? "", /^[\w.-]+\/[\w.-]+$/);
assert.match(runId ?? "", /^\d+$/);
const gh = (...args) =>
  execFileSync("gh", args, { encoding: "utf8", maxBuffer: 10_000_000 });
const api = (endpoint, ...args) => JSON.parse(gh("api", endpoint, ...args));
const endpoint = `repos/${repo}`;
const run = api(`${endpoint}/actions/runs/${runId}`);
const workflow = api(`${endpoint}/actions/workflows/ci.yml`);
const jobs = api(`${endpoint}/actions/runs/${runId}/jobs?per_page=100`);
assert.equal(
  jobs.total_count,
  jobs.jobs.length,
  "Job inventory is incomplete.",
);
const sha = validateReleaseRun(run, jobs.jobs, workflow.id, repo);
const metadata = api(`${endpoint}/contents/package.json?ref=${sha}`);
const pkg = JSON.parse(
  Buffer.from(metadata.content, "base64").toString("utf8"),
);
assert.equal(pkg.name, "openplan-studio");
const files = releaseFiles(pkg.version),
  tag = "v" + pkg.version;
const tagRefs = api(`${endpoint}/git/matching-refs/tags/${tag}`);
if (tagRefs.some((ref) => ref.ref === `refs/tags/${tag}`)) {
  assert.equal(
    api(`${endpoint}/commits/${tag}`).sha,
    sha,
    "The existing version tag points to a different commit; preserve it.",
  );
}
const inventory = api(
  `${endpoint}/actions/runs/${runId}/artifacts?per_page=100`,
);
assert.equal(
  inventory.total_count,
  inventory.artifacts.length,
  "Artifact inventory is incomplete.",
);
await withReleaseStaging(async (root) => {
  const hashes = new Map();
  async function digest(file) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
  }
  for (const [name, expected] of Object.entries(files)) {
    const matches = inventory.artifacts.filter(
      (a) => a.name === name && !a.expired,
    );
    assert.equal(matches.length, 1, `Expected one current artifact: ${name}`);
    const artifact = matches[0];
    assert.equal(artifact.workflow_run?.id, Number(runId));
    assert.equal(artifact.workflow_run?.head_sha, sha);
    const archive = path.join(root, artifact.id + ".zip");
    const descriptor = openSync(archive, "w");
    try {
      const download = spawnSync(
        "gh",
        ["api", `${endpoint}/actions/artifacts/${artifact.id}/zip`],
        { stdio: ["ignore", descriptor, "inherit"] },
      );
      if (download.error) throw download.error;
      assert.equal(download.status, 0, `Artifact download failed: ${name}`);
    } finally {
      closeSync(descriptor);
    }
    assert.equal(
      "sha256:" + (await digest(archive)),
      artifact.digest,
      `Artifact archive digest mismatch: ${name}`,
    );
    const entries = execFileSync("unzip", ["-Z1", archive], {
      encoding: "utf8",
    })
      .trimEnd()
      .split("\n");
    assert.deepEqual(
      entries.sort(),
      [...expected].sort(),
      `Unexpected archive contents: ${name}`,
    );
    const folder = path.join(root, name);
    await fs.mkdir(folder, { recursive: true });
    execFileSync("unzip", ["-q", "-o", archive, "-d", folder]);
    for (const original of expected) {
      const file = path.join(folder, original);
      assert.ok(
        (await fs.lstat(file)).isFile(),
        `Artifact is not a regular file: ${original}`,
      );
      const normalized = original.replaceAll(" ", "."),
        destination = path.join(root, normalized);
      await fs.rename(file, destination);
      hashes.set(normalized, await digest(destination));
    }
    await fs.rm(archive);
  }
  const manifest = path.join(root, "SHA256SUMS.txt");
  await fs.writeFile(
    manifest,
    [...hashes]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, hash]) => `${hash}  ${name}`)
      .join("\n") + "\n",
  );
  hashes.set("SHA256SUMS.txt", await digest(manifest));
  const ownership = `<!-- openplan-ci-run:${runId} commit:${sha} -->`;
  const releases = api(`${endpoint}/releases?per_page=100`);
  let release = releases.find((r) => r.tag_name === tag);
  if (release && !release.draft) {
    verifyReleaseAssets(
      api(`${endpoint}/releases/${release.id}/assets?per_page=100`),
      hashes,
    );
    console.log(
      "Release already published with matching assets:",
      release.html_url,
    );
    return;
  }
  if (release) {
    assert.equal(
      release.target_commitish,
      sha,
      "Existing draft targets a different commit.",
    );
    assert.ok(
      release.body?.includes(ownership),
      "Existing draft is not owned by this CI publication.",
    );
  } else {
    const generated = api(
      `${endpoint}/releases/generate-notes`,
      "--method",
      "POST",
      "-f",
      `tag_name=${tag}`,
      "-f",
      `target_commitish=${sha}`,
    );
    const notes = [
      process.env.RELEASE_NOTES?.trim(),
      `Unsigned desktop alpha for macOS Apple Silicon, Windows x64 and Linux x64. Production builds, unit/UI tests, packaged-app checks and installed-app save, export, insertion and reopen workflows passed on all three systems in [the verified build](${run.html_url}).`,
      `Source: [${sha.slice(0, 7)}](https://github.com/${repo}/commit/${sha}). See [implemented features and limitations](https://github.com/${repo}/blob/${sha}/README.md).`,
      "Installers are unsigned and macOS notarization is not configured. Automated checks cover macOS DMG copying and detached-volume launch, Windows silent NSIS installation/registration/removal, and Linux DEB installation/removal on GitHub-hosted runners. Manual installer dialogs, downloaded-app trust prompts, upgrades and macOS Intel remain unqualified. Full Revu feature parity is not complete. Verify downloads against SHA256SUMS.txt.",
      generated.body,
      ownership,
    ]
      .filter(Boolean)
      .join("\n\n");
    // The create response owns the new resource identity. A collection read
    // immediately after creation can still omit the draft on GitHub.
    release = api(
      `${endpoint}/releases`,
      "--method",
      "POST",
      "-f",
      `tag_name=${tag}`,
      "-f",
      `target_commitish=${sha}`,
      "-f",
      `name=OpenPlan Studio ${pkg.version}`,
      "-f",
      `body=${notes}`,
      "-F",
      "prerelease=true",
      "-F",
      "draft=true",
    );
    assert.ok(
      release.id && release.draft,
      "GitHub did not return a draft release.",
    );
  }
  const existing = api(
    `${endpoint}/releases/${release.id}/assets?per_page=100`,
  );
  assert.ok(
    existing.every((a) => hashes.has(a.name)),
    "The draft contains unexpected assets; preserve them for review.",
  );
  for (const [name, checksum] of hashes) {
    if (
      existing.some(
        (a) =>
          a.name === name &&
          a.state === "uploaded" &&
          a.digest === "sha256:" + checksum,
      )
    )
      continue;
    gh(
      "release",
      "upload",
      tag,
      path.join(root, name),
      "--repo",
      repo,
      "--clobber",
    );
  }
  verifyReleaseAssets(
    api(`${endpoint}/releases/${release.id}/assets?per_page=100`),
    hashes,
  );
  gh("release", "edit", tag, "--repo", repo, "--draft=false", "--prerelease");
  const url = `https://github.com/${repo}/releases/tag/${tag}`;
  console.log("Published verified alpha:", url);
  if (process.env.GITHUB_STEP_SUMMARY)
    await fs.appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `Published [${tag}](${url}) from verified build ${runId}. All seven release asset digests matched.\n`,
    );
});
console.log("Removed owned release staging directory.");
