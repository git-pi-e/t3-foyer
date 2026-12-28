// Runs T3's own command line against a throwaway lab, and never against the user's server.
import * as CP from "node:child_process";
import * as OS from "node:os";
import * as Path from "node:path";

export const lab = process.env.LAB_HOME ?? "/tmp/foyer-lab";
export const base = Path.join(lab, "t3");
export const t3 = process.env.LAB_T3 ?? Path.join(OS.homedir(), ".local/bin/t3");

export const env = {
  ...process.env,
  // T3 reads PATH from the login shell, and a long shell profile makes that time out after 20 seconds.
  SHELL: "/bin/sh",
  T3CODE_HOME: base,
  T3CODE_NO_BROWSER: "1",
  LAB_LOG: Path.join(lab, "prompts.log"),
};
// A parent T3 thread sets these, and they would point the lab at the real server.
for (const name of Object.keys(env)) {
  if (/^T3CODE_(?!HOME|NO_BROWSER)|^T3_/.test(name)) delete env[name];
}

export const cli = (...args) =>
  CP.execFileSync(t3, [...args, "--base-dir", base], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Starts a thread with the scripted agent. `folder` is one of the demo projects. */
export const startThread = (folder, title, message, ...flags) =>
  cli("thread", "start", Path.join(lab, folder), message, "--title", title, "--provider", "lab", "--model", "default", ...flags);
