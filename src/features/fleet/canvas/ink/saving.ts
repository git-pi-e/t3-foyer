// Keeps the drawings in IndexedDB. What is not saved yet is tried again until it is, and survives a reload in localStorage.
import { DATABASE, readRecord, UNSAVED_KEY, type InkRecord } from "./records";

/** Null for a drawing that was deleted. */
export type Changes = ReadonlyMap<string, InkRecord | null>;

interface Events {
  readonly onLoad: (records: ReadonlyArray<InkRecord>, unreadable: number) => void;
  /** After three failures in a row. */
  readonly onTrouble: (error: unknown) => void;
  readonly onSaved: () => void;
  readonly onUnread: (error: unknown) => void;
}

const finished = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const written = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });

const short = (value: number) => Math.round(value * 100) / 100;
const packed = (record: InkRecord): InkRecord =>
  record.kind === "pen" ? { ...record, points: record.points.map(({ x, y }) => ({ x: short(x), y: short(y) })) } : record;

function readUnsaved(): ReadonlyArray<readonly [string, unknown]> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(UNSAVED_KEY) ?? "[]");
    // The database takes no record without its id, and would refuse the others along with it.
    const fits = (entry: unknown) => Array.isArray(entry) && typeof entry[0] === "string" && (entry[1] === null || entry[1]?.id === entry[0]);
    return Array.isArray(list) ? list.filter(fits) : [];
  } catch {
    return [];
  }
}

export function createSaving({ onLoad, onTrouble, onSaved, onUnread }: Events) {
  const waiting = new Map<string, unknown>();
  let connection: Promise<IDBDatabase> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isBusy = false;
  let failures = 0;

  function disconnect() {
    connection?.then((database) => database.close()).catch(() => {});
    connection = null;
  }

  async function open(): Promise<IDBDatabase> {
    const request = indexedDB.open(DATABASE.name, DATABASE.version);
    request.onupgradeneeded = () => request.result.createObjectStore(DATABASE.store, { keyPath: "id" });
    const database = await finished(request);
    // The second one says that another window wants a newer version and waits until this one lets go.
    database.onclose = database.onversionchange = disconnect;
    return database;
  }
  const connect = () => (connection ??= open());

  async function write() {
    clearTimeout(timer);
    if (isBusy || waiting.size === 0) return;
    isBusy = true;
    const sent = [...waiting];
    try {
      const transaction = (await connect()).transaction(DATABASE.store, "readwrite");
      const store = transaction.objectStore(DATABASE.store);
      for (const [id, record] of sent) void (record === null ? store.delete(id) : store.put(record));
      await written(transaction);
      // One that changed again meanwhile still waits.
      for (const [id, record] of sent) if (waiting.get(id) === record) waiting.delete(id);
      failures = 0;
      if (waiting.size === 0) {
        localStorage.removeItem(UNSAVED_KEY);
        onSaved();
      }
    } catch (error) {
      disconnect();
      failures += 1;
      if (failures === 3) onTrouble(error);
    }
    isBusy = false;
    if (waiting.size > 0) timer = setTimeout(write, failures ? Math.min(8_000, 100 * 2 ** failures) : 0);
  }

  function save(changes: ReadonlyMap<string, unknown>) {
    for (const [id, record] of changes) waiting.set(id, record);
    void write();
  }

  async function read(attempt = 0) {
    try {
      const store = (await connect()).transaction(DATABASE.store, "readonly").objectStore(DATABASE.store);
      const all: ReadonlyArray<{ readonly id: string }> = await finished(store.getAll());
      const stored = new Map<string, unknown>([...all.map((raw) => [raw.id, raw] as const), ...waiting]);
      const records = [...stored.values()].filter((raw) => raw !== null).map(readRecord);
      const known = records.filter((record) => record !== null);
      onLoad(known, records.length - known.length);
    } catch (error) {
      disconnect();
      if (attempt === 0) onUnread(error);
      setTimeout(() => void read(attempt + 1), Math.min(10_000, 500 * 2 ** attempt));
    }
  }

  return {
    load: () => {
      // First of all, or a second visit without the database would write its own list over this one.
      save(new Map(readUnsaved()));
      void read();
    },
    save: (changes: Changes) => save(new Map([...changes].map(([id, record]) => [id, record && packed(record)]))),
    retry: () => void write(),
    /** The page goes away. Small drawings first, so that a large picture is the one that does not fit. */
    leave: () => {
      const entries = [...waiting].map((entry) => JSON.stringify(entry)).sort((a, b) => a.length - b.length);
      for (let count = entries.length; count > 0; count -= 1) {
        try {
          return localStorage.setItem(UNSAVED_KEY, `[${entries.slice(0, count).join(",")}]`);
        } catch {
          // No room for the largest one.
        }
      }
    },
  };
}
