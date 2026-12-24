// The Vite plugin that puts Foyer into a T3 Code build without changing a T3 file.
import * as FS from "node:fs";
import * as Path from "node:path";

import { CAPABILITIES, SLOTS } from "./contract.mjs";

const SLOT_PREFIX = "\0foyer-slot:";
const EXTENSIONS = [".tsx", ".ts"];

export function moduleFile(webSrc, module) {
  return EXTENSIONS.map((extension) => Path.join(webSrc, module + extension)).find((file) =>
    FS.existsSync(file),
  );
}

const withoutQuery = (id) => id.replace(/[?#].*$/, "");

/**
 * @param {{
 *   webSrc: string,
 *   foyerSrc: string,
 *   disabledSlots: string[],
 *   disabledCapabilities: string[],
 *   buildInfo: Record<string, unknown>,
 *   defaults: unknown,
 * }} options
 */
export function foyerPlugin(options) {
  const { buildInfo, defaults } = options;
  // Vite reports real paths, so a checkout behind a symlink would never match otherwise.
  const webSrc = FS.realpathSync(options.webSrc);
  const foyerSrc = FS.realpathSync(options.foyerSrc);
  const slotByFile = new Map();
  for (const slot of SLOTS) {
    const file = moduleFile(webSrc, slot.module);
    if (file && !options.disabledSlots.includes(slot.id)) slotByFile.set(file, slot);
  }
  const slotNames = new Set([...slotByFile.values()].map((slot) => Path.basename(slot.module)));
  const stubbed = new Map(
    CAPABILITIES.filter(({ id }) => options.disabledCapabilities.includes(id)).map(({ id }) => {
      const host = EXTENSIONS.map((ext) => Path.join(foyerSrc, "host", id + ext)).find((file) =>
        FS.existsSync(file),
      );
      const stub = EXTENSIONS.map((ext) => Path.join(foyerSrc, "host/stubs", id + ext)).find(
        (file) => FS.existsSync(file),
      );
      return [host, stub];
    }),
  );

  return {
    name: "foyer",
    enforce: "pre",
    config: () => ({
      define: {
        __FOYER_BUILD__: JSON.stringify(buildInfo),
        __FOYER_DEFAULTS__: JSON.stringify(defaults),
      },
    }),
    async resolveId(source, importer, resolveOptions) {
      if (source.startsWith(SLOT_PREFIX)) return source;
      if (!importer) return null;
      // The stand-in imports the real module, so its own imports pass through.
      if (importer.startsWith(SLOT_PREFIX)) return null;
      const name = Path.basename(withoutQuery(source)).replace(/\.tsx?$/, "");
      const mayBeSlot = slotNames.has(name);
      const mayBeStubbed = stubbed.size > 0 && importer.startsWith(foyerSrc);
      if (!mayBeSlot && !mayBeStubbed) return null;
      const resolved = await this.resolve(source, importer, { ...resolveOptions, skipSelf: true });
      if (!resolved || resolved.external) return resolved;
      const file = withoutQuery(resolved.id);
      const slot = slotByFile.get(file);
      if (slot) return SLOT_PREFIX + slot.id;
      return stubbed.get(file) ?? resolved;
    },
    load(id) {
      if (!id.startsWith(SLOT_PREFIX)) return null;
      const slotId = id.slice(SLOT_PREFIX.length);
      const [file, slot] = [...slotByFile].find(([, entry]) => entry.id === slotId);
      const original = JSON.stringify(file);
      const kernel = JSON.stringify(Path.join(foyerSrc, "kernel/slot.tsx"));
      return {
        code: [
          `import { ${slot.export} as Original } from ${original};`,
          `import { wrapSlot } from ${kernel};`,
          `export * from ${original};`,
          `export const ${slot.export} = /* @__PURE__ */ wrapSlot(${JSON.stringify(slotId)}, Original);`,
        ].join("\n"),
        map: null,
      };
    },
  };
}
