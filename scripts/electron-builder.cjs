const { ensureArtifacts } = require("./artifacts.cjs");
const metadata = require("../package.json");
const path = require("node:path");
const artifacts = ensureArtifacts();
module.exports = {
  ...metadata.build,
  directories: { output: artifacts.release, buildResources: artifacts.build },
  files: [
    { from: artifacts.dist, to: "dist", filter: ["**/*"] },
    "electron/**/*",
    "package.json",
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
  ],
  icon: path.join(artifacts.build, "icon.png"),
};
