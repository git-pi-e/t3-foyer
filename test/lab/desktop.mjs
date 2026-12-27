// Opens the real T3 Code desktop app on the lab's data, showing a Foyer build.
// It is for a contained Linux machine only, because it opens a window with invented threads.
// Seed the data first: node test/lab/start.mjs --seed
// Then: node test/lab/desktop.mjs <build folder>
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as Path from "node:path";

if (process.platform === "darwin") {
  console.error("This would open a second T3 Code window on your desktop. Run it in a contained Linux machine.");
  process.exit(2);
}
const base = Path.join(FS.realpathSync(process.env.LAB_HOME ?? "/tmp/foyer-lab"), "t3");
const settings = Path.join(base, "userdata/desktop-settings.json");
const saved = FS.existsSync(settings) ? JSON.parse(FS.readFileSync(settings, "utf8")) : {};
const directory = FS.realpathSync(process.argv[2]);
FS.writeFileSync(settings, JSON.stringify({ ...saved, customFrontend: { directory } }));

const app = process.env.T3_BINARY ?? "/opt/T3 Code (Nightly)/t3code";
const child = CP.spawn(app, ["--no-sandbox", "--remote-debugging-port=9444", "--password-store=basic"], {
  env: { ...process.env, T3CODE_HOME: base, T3CODE_PORT: "3993", T3CODE_DISABLE_AUTO_UPDATE: "1" },
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 0));
