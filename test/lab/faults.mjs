// A Vite plugin for tests only. One build can then lose any connection point while it runs.
// The page reads localStorage["foyer:faults"], such as {"hero":"off","threads":"throw"}.
// "off" does what `bin/build check` does to a part that no longer fits, and "throw" crashes it in use.
import * as FS from "node:fs";
import * as Path from "node:path";

import { CAPABILITIES } from "../../engine/contract.mjs";

const PREFIX = "\0foyer-fault:";
const MODE = (id) => `(JSON.parse(globalThis.localStorage?.getItem("foyer:faults") ?? "{}")[${JSON.stringify(id)}])`;

export default function faults(plan) {
  const source = FS.realpathSync(plan.foyerSrc);
  const file = (folder, id) =>
    [".tsx", ".ts"].map((extension) => Path.join(source, folder, id + extension)).find((path) => FS.existsSync(path));
  const hosts = new Map(CAPABILITIES.map(({ id }) => [file("host", id), id]));
  return {
    name: "foyer-faults",
    enforce: "pre",
    async resolveId(request, importer, options) {
      if (request.startsWith(PREFIX)) return request;
      if (!importer?.startsWith(source)) return null;
      const resolved = await this.resolve(request, importer, { ...options, skipSelf: true });
      const id = hosts.get(resolved?.id.replace(/[?#].*$/, ""));
      return id ? PREFIX + id : resolved;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const name = id.slice(PREFIX.length);
      const stub = file("host/stubs", name);
      const names = [...FS.readFileSync(stub, "utf8").matchAll(/^export (?:const|function) (\w+)/gm)].map(([, found]) => found);
      return [
        `import * as real from ${JSON.stringify(file("host", name))};`,
        `import * as stub from ${JSON.stringify(stub)};`,
        `const mode = ${MODE(name)};`,
        `const broken = () => { throw new Error(${JSON.stringify(`T3 Code changed ${name}`)}); };`,
        ...names.map(
          (found) => `export const ${found} = mode === "off" ? stub.${found} : mode === "throw" ? broken : real.${found};`,
        ),
      ].join("\n");
    },
    transform(code, id) {
      if (!id.startsWith("\0foyer-slot:")) return null;
      const slot = id.slice("\0foyer-slot:".length);
      return { code: code.replace(/= (\/\* @__PURE__ \*\/ wrapSlot)/, `= ${MODE(slot)} === "off" ? Original : $1`), map: null };
    },
  };
}
