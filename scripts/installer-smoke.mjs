import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { realpath } from "node:fs";
import { promisify } from "node:util";
const nativePath = promisify(realpath.native);
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ensureArtifacts } from "./artifacts.cjs";
import { releaseFiles } from "./release-contract.mjs";

const artifacts = ensureArtifacts();
const pkg = JSON.parse(await fs.readFile("package.json", "utf8"));
const product = pkg.build.productName;
if (process.platform !== "darwin") {
  assert.equal(
    process.env.GITHUB_ACTIONS,
    "true",
    "System installation checks require GitHub Actions.",
  );
  assert.equal(
    process.env.RUNNER_ENVIRONMENT,
    "github-hosted",
    "Never install or uninstall system packages on a personal or self-hosted runner.",
  );
}
function command(
  file,
  args,
  { capture = false, allowFailure = false, ...options } = {},
) {
  const result = spawnSync(file, args, {
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    ...options,
  });
  if (result.error) throw result.error;
  if (!allowFailure && result.status !== 0)
    throw new Error(
      `${path.basename(file)} failed (${result.signal ?? result.status}).`,
    );
  return result;
}
async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
function smoke(executable) {
  console.log("Testing installed application:", executable);
  command(process.execPath, ["scripts/desktop-smoke.mjs"], {
    env: { ...process.env, OPENPLAN_EXECUTABLE: executable },
  });
}
// Resolve the fresh directory at its owner: Windows temporary paths can use
// 8.3 aliases, while installed shortcuts return the long path to the same file.
const root = await nativePath(
  await fs.mkdtemp(path.join(artifacts.root, "installation-")),
);
try {
  const files = releaseFiles(pkg.version);
  if (process.platform === "darwin") {
    const dmg = path.join(
      artifacts.release,
      files["openplan-studio-macOS"].find((f) => f.endsWith(".dmg")),
    );
    const mount = path.join(root, "mounted-dmg"),
      applications = path.join(root, "Applications");
    await fs.mkdir(mount);
    await fs.mkdir(applications);
    let mounted = false;
    try {
      command("hdiutil", [
        "attach",
        "-readonly",
        "-nobrowse",
        "-mountpoint",
        mount,
        dmg,
      ]);
      mounted = true;
      const installed = path.join(applications, product + ".app");
      command("ditto", [path.join(mount, product + ".app"), installed]);
      command("hdiutil", ["detach", mount]);
      mounted = false;
      const executable = path.join(installed, "Contents", "MacOS", product);
      assert.ok(
        await exists(executable),
        "DMG copy did not install the application.",
      );
      smoke(executable);
      await fs.rm(installed, { recursive: true });
      assert.equal(await exists(installed), false);
      console.log(
        "Installed app check passed: macOS DMG copy, detached-volume launch, full desktop workflow and removal.",
      );
    } finally {
      if (mounted) command("hdiutil", ["detach", mount]);
    }
  } else if (process.platform === "win32") {
    const setup = path.join(
      artifacts.release,
      files["openplan-studio-Windows"].find((f) => f.includes(" Setup ")),
    );
    const directory = path.join(root, "Installed application");
    const executable = path.join(directory, product + ".exe");
    const env = {
      ...process.env,
      OPENPLAN_INSTALL_PRODUCT: product,
      OPENPLAN_INSTALL_GUID: pkg.build.nsis.guid,
    };
    assert.ok(
      env.OPENPLAN_INSTALL_GUID,
      "Pin the Windows application GUID before installation testing.",
    );
    const powershell = (source) =>
      command(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-EncodedCommand",
          Buffer.from(
            "$ProgressPreference = 'SilentlyContinue'\n" + source,
            "utf16le",
          ).toString("base64"),
        ],
        { capture: true, env },
      ).stdout.trim();
    const registrations = () =>
      JSON.parse(
        powershell(`
      $ErrorActionPreference = 'Stop'
      $records = @(foreach ($root in @('HKCU:\\Software','HKLM:\\Software','HKCU:\\Software\\WOW6432Node','HKLM:\\Software\\WOW6432Node')) {
        $installation = Get-ItemProperty -LiteralPath (Join-Path $root $env:OPENPLAN_INSTALL_GUID) -ErrorAction SilentlyContinue
        $uninstall = Get-ItemProperty -LiteralPath (Join-Path $root ('Microsoft\\Windows\\CurrentVersion\\Uninstall\\' + $env:OPENPLAN_INSTALL_GUID)) -ErrorAction SilentlyContinue
        if (($null -ne $installation) -or ($null -ne $uninstall)) {
          [PSCustomObject]@{ InstallLocation = $installation.InstallLocation; UninstallString = $uninstall.UninstallString; HasInstallation = ($null -ne $installation); HasUninstall = ($null -ne $uninstall) }
        }
      })
      ConvertTo-Json -Compress -InputObject $records
    `),
      );
    assert.deepEqual(
      registrations(),
      [],
      "Preserve any existing OpenPlan installation.",
    );
    let attempted = false;
    let shortcut;
    try {
      attempted = true;
      // NSIS requires /D last and unquoted, even when its path has spaces.
      command(setup, ["/S", "/currentuser", `/D=${directory}`], {
        windowsVerbatimArguments: true,
        argv0: `"${setup}"`,
      });
      assert.ok(
        await exists(executable),
        "NSIS did not install to the requested directory.",
      );
      const records = registrations();
      assert.equal(records.length, 1);
      assert.equal(records[0].HasInstallation, true);
      assert.equal(records[0].HasUninstall, true);
      const uninstallCommand = /^"([^"\r\n]+)" \/currentuser$/.exec(
        records[0].UninstallString,
      );
      assert.ok(uninstallCommand, "Unexpected per-user uninstall command.");
      assert.equal(
        (await nativePath(uninstallCommand[1])).toLowerCase(),
        (
          await nativePath(path.join(directory, `Uninstall ${product}.exe`))
        ).toLowerCase(),
      );
      assert.equal(
        (await nativePath(records[0].InstallLocation)).toLowerCase(),
        (await nativePath(directory)).toLowerCase(),
      );
      const link = JSON.parse(
        powershell(`
        $ErrorActionPreference = 'Stop'
        $link = Join-Path ([Environment]::GetFolderPath('Programs')) ($env:OPENPLAN_INSTALL_PRODUCT + '.lnk')
        if (!(Test-Path -LiteralPath $link)) { throw 'Installed Start menu shortcut is missing.' }
        $shell = New-Object -ComObject WScript.Shell
        @{ path = $link; target = $shell.CreateShortcut($link).TargetPath } | ConvertTo-Json -Compress
      `),
      );
      shortcut = link.path;
      assert.equal(
        (await nativePath(link.target)).toLowerCase(),
        (await nativePath(executable)).toLowerCase(),
      );
      smoke(executable);
    } finally {
      if (attempted) {
        const uninstaller = path.join(directory, `Uninstall ${product}.exe`);
        if (await exists(uninstaller)) {
          // _?= runs in place, so waiting for this process waits for removal.
          command(uninstaller, ["/S", "/currentuser", `_?=${directory}`], {
            windowsVerbatimArguments: true,
            argv0: `"${uninstaller}"`,
          });
        }
        assert.equal(
          await exists(executable),
          false,
          "Installed executable remains after uninstall.",
        );
        assert.deepEqual(
          registrations(),
          [],
          "Uninstall registration remains after uninstall.",
        );
        if (shortcut)
          assert.equal(
            await exists(shortcut),
            false,
            "Start menu shortcut remains after uninstall.",
          );
      }
    }
    console.log(
      "Installed app check passed: Windows NSIS install, registration, Start menu target, full desktop workflow and uninstall.",
    );
  } else if (process.platform === "linux") {
    const deb = path.join(
      artifacts.release,
      files["openplan-studio-Linux"].find((f) => f.endsWith(".deb")),
    );
    const field = (name) =>
      command("dpkg-deb", ["--field", deb, name], {
        capture: true,
      }).stdout.trim();
    const name = field("Package"),
      version = field("Version");
    assert.equal(name, pkg.name);
    const prior = command("dpkg-query", ["--status", name], {
      capture: true,
      allowFailure: true,
    });
    assert.equal(
      prior.status,
      1,
      "Preserve an existing package or investigate the package-query failure.",
    );
    let attempted = false,
      executable;
    try {
      attempted = true;
      command("sudo", [
        "-n",
        "apt-get",
        "install",
        "-y",
        "--no-install-recommends",
        deb,
      ]);
      assert.equal(
        command("dpkg-query", ["--show", "--showformat=${Status}", name], {
          capture: true,
        }).stdout,
        "install ok installed",
      );
      assert.equal(
        command("dpkg-query", ["--show", "--showformat=${Version}", name], {
          capture: true,
        }).stdout,
        version,
      );
      const entries = command("dpkg-query", ["--listfiles", name], {
        capture: true,
      }).stdout.split("\n");
      const binary = pkg.build.linux.executableName ?? pkg.name;
      const candidates = entries.filter(
        (f) => f.startsWith("/opt/") && f.endsWith("/" + binary),
      );
      assert.equal(candidates.length, 1);
      executable = candidates[0];
      assert.equal(
        await fs.realpath("/usr/bin/" + binary),
        await fs.realpath(executable),
      );
      const desktopEntries = entries.filter(
        (f) =>
          f.startsWith("/usr/share/applications/") && f.endsWith(".desktop"),
      );
      assert.equal(
        desktopEntries.length,
        1,
        "Expected one installed desktop entry.",
      );
      assert.ok(
        await exists(desktopEntries[0]),
        "Installed desktop entry is missing.",
      );
      smoke(executable);
    } finally {
      if (attempted) command("sudo", ["-n", "dpkg", "--purge", name]);
      if (executable)
        assert.equal(
          await exists(executable),
          false,
          "Installed executable remains after removal.",
        );
      assert.equal(
        await exists(
          "/usr/bin/" + (pkg.build.linux.executableName ?? pkg.name),
        ),
        false,
      );
    }
    console.log(
      "Installed app check passed: Linux DEB package installation, executable registration, full desktop workflow and package removal.",
    );
  } else throw new Error("Unsupported installation test platform.");
} catch (error) {
  console.error(
    "Installation verification failed; owned directory retained:",
    root,
  );
  throw error;
}
await fs.rm(root, { recursive: true });
console.log("Removed owned installation test directory.");
