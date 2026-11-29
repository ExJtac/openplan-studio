const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const marker = ".openplan-artifacts.json";

function artifactPaths(
  project = path.resolve(__dirname, ".."),
  temporary = os.tmpdir(),
) {
  project = fs.realpathSync(project);
  temporary = fs.realpathSync(temporary);
  const relative = path.relative(project, temporary);
  if (
    !relative ||
    (!relative.startsWith(".." + path.sep) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  )
    throw new Error(
      "OpenPlan build artifacts require a temporary folder outside the checkout.",
    );
  const identity = createHash("sha256")
    .update(project)
    .digest("hex")
    .slice(0, 16);
  const root = path.join(temporary, `openplan-studio-${identity}`);
  return {
    project,
    root,
    dist: path.join(root, "dist"),
    public: path.join(root, "public"),
    build: path.join(root, "build"),
    release: path.join(root, "release"),
    tests: path.join(root, "test-results"),
    cache: path.join(root, "cache"),
  };
}
function checkOwner(paths) {
  if (fs.lstatSync(paths.root).isSymbolicLink())
    throw new Error("Refusing a linked artifact directory.");
  const owner = JSON.parse(
    fs.readFileSync(path.join(paths.root, marker), "utf8"),
  );
  if (
    owner.kind !== "openplan-generated-artifacts-v1" ||
    owner.project !== paths.project
  )
    throw new Error(
      `Artifact ownership does not match this checkout: ${paths.root}`,
    );
}
function ensureArtifacts(paths = artifactPaths()) {
  try {
    fs.mkdirSync(paths.root);
    fs.writeFileSync(
      path.join(paths.root, marker),
      JSON.stringify({
        kind: "openplan-generated-artifacts-v1",
        project: paths.project,
      }) + "\n",
      { flag: "wx" },
    );
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    checkOwner(paths);
  }
  return paths;
}
function cleanArtifacts(paths = artifactPaths()) {
  try {
    checkOwner(paths);
  } catch (error) {
    if (error.code === "ENOENT" && !fs.existsSync(paths.root)) return;
    throw error;
  }
  fs.rmSync(paths.root, { recursive: true });
}
module.exports = { artifactPaths, ensureArtifacts, cleanArtifacts };
if (require.main === module) {
  const command = process.argv[2];
  if (command === "clean") {
    cleanArtifacts();
    console.log("Removed owned OpenPlan build and test artifacts.");
  } else if (command === "ci") {
    const paths = ensureArtifacts();
    if (!process.env.GITHUB_ENV)
      throw new Error("GITHUB_ENV is required for CI path setup.");
    fs.appendFileSync(
      process.env.GITHUB_ENV,
      `OPENPLAN_RELEASE_DIR=${paths.release}\nOPENPLAN_TEST_DIR=${paths.tests}\n`,
    );
    console.log("Generated files:", paths.root);
  } else if (command === "paths")
    console.log(JSON.stringify(artifactPaths(), null, 2));
  else throw new Error("Use paths, ci, or clean.");
}
