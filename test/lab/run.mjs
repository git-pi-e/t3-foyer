// Runs lab suites over several throwaway T3 servers at once, then removes the servers.
// node test/lab/run.mjs <build folder> themes check [--labs 3]
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

const here = Path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = args.indexOf("--labs");
const labs = flag < 0 ? 3 : Number(args.splice(flag, 2)[1]);
const [build, ...suites] = args;
if (!build || suites.length === 0 || !(labs > 0)) {
  console.error("node test/lab/run.mjs <build folder> <suite>... [--labs 3]");
  process.exit(2);
}

const folder = FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-labs-"));
const servers = [];
const cleanUp = async () => {
  const ended = servers.map((server) => server.exitCode ?? new Promise((resolve) => server.on("exit", resolve)));
  for (const server of servers) server.kill();
  await Promise.all(ended);
  FS.rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
};
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => void cleanUp().finally(() => process.exit(1)));
}

const since = (start) => `${((performance.now() - start) / 1_000).toFixed(0)} s`;

function startLab(index) {
  const port = 4_100 + index * 10;
  const env = {
    ...process.env,
    LAB_HOME: Path.join(folder, `lab-${index}`),
    LAB_PORT: String(port),
    LAB_ORIGIN: `http://127.0.0.1:${port}`,
    LAB_SHARD: `${index}/${labs}`,
  };
  const server = CP.spawn(process.execPath, [Path.join(here, "start.mjs"), build], { env });
  servers.push(server);
  return new Promise((resolve, reject) => {
    let said = "";
    for (const stream of [server.stdout, server.stderr]) {
      stream.on("data", (data) => {
        said += data;
        if (said.includes("ready ")) resolve(env);
      });
    }
    server.on("exit", () => reject(new Error(`Lab ${index} did not start.\n${said}`)));
  });
}

function runSuite(suite, env) {
  return new Promise((resolve) => {
    const child = CP.spawn(process.execPath, [Path.join(here, `${suite}.mjs`)], { env });
    let rest = "";
    child.stdout.on("data", (data) => {
      const lines = (rest + data).split("\n");
      rest = lines.pop();
      // Each lab ends with a total of its own, which would read as the whole.
      for (const line of lines) if (/^(ok|FAIL|LOW|\s+\S)/.test(line)) console.log(line);
    });
    child.stderr.on("data", (data) => process.stderr.write(data));
    child.on("exit", (code) => resolve(code === 0));
  });
}

let passed = true;
try {
  const start = performance.now();
  const environments = await Promise.all(Array.from({ length: labs }, (_, index) => startLab(index)));
  console.log(`${labs} labs ready in ${since(start)}`);
  for (const suite of suites) {
    const began = performance.now();
    const results = await Promise.all(environments.map((env) => runSuite(suite, env)));
    const ok = results.every(Boolean);
    passed &&= ok;
    console.log(`${suite} ${ok ? "passed" : "FAILED"} in ${since(began)}\n`);
  }
} finally {
  await cleanUp();
}
process.exit(passed ? 0 : 1);
