// CPU and memory of a machine, and its disk once that is nearly full, for its box on the board and for the sheet.
import type { FleetResources } from "../../../../host/fleetTypes";
import { useNow } from "../../../../ui/kit";
import { useBoard, useCanvas, useLive } from "../context";
import { Gauge } from "../tiles/pieces";

const FRESH = 35_000;
/** The disk is only worth a bar with less than this share free. */
const NEARLY_FULL = 0.1;

const GIB = 2 ** 30;

export function amount(bytes: number): string {
  if (bytes < GIB) return `${Math.round((bytes / GIB) * 1024)} MiB`;
  return `${(bytes / GIB).toLocaleString(undefined, { maximumFractionDigits: bytes < 10 * GIB ? 1 : 0 })} GiB`;
}

export function useResources(machine: string): FleetResources | null {
  const { api } = useCanvas();
  const online = useBoard(({ model }) => model.machines.get(machine)?.online ?? false);
  const result = useLive(`load ${machine} ${online}`, () => (online ? api.config.liveHostResources({ environmentId: machine, input: {} }) : null));
  const now = useNow();
  // It counts from its arrival here, because the clocks of two machines differ.
  return result?._tag === "Success" && now - result.timestamp < FRESH ? result.value : null;
}

/** A share from 0 to 1, or null for a number that cannot be right. */
const share = (value: number) => (value >= 0 && value <= 1 ? value : null);

function Meter({ name, value, title }: { readonly name: string; readonly value: number | null; readonly title: string }) {
  if (value === null) return <Gauge name={name} value="–" share={0} tone={undefined} title="No reading now" />;
  const percent = Math.round(value * 100);
  return <Gauge name={name} value={`${percent}%`} share={percent} tone={percent < 80 ? undefined : percent < 95 ? "wait" : "bad"} title={title} />;
}

export function Load({ machine }: { readonly machine: string }) {
  const read = useResources(machine);
  const { cpuUtilization, cpuCount = 0, availableMemoryBytes = 0, totalMemoryBytes = 0 } = read ?? {};
  const [diskFree, diskTotal] = [read?.diskFreeBytes ?? 0, read?.diskTotalBytes ?? 0];
  const disk = share(1 - diskFree / diskTotal);
  return (
    <span className="fc-load">
      <Meter name="CPU" value={share(cpuUtilization ?? NaN)} title={`${cpuCount} processors`} />
      <Meter name="Memory" value={share(1 - availableMemoryBytes / totalMemoryBytes)} title={`${amount(availableMemoryBytes)} of ${amount(totalMemoryBytes)} free`} />
      {disk !== null && disk > 1 - NEARLY_FULL ? <Meter name="Disk" value={disk} title={`${amount(diskFree)} of ${amount(diskTotal)} free`} /> : null}
    </span>
  );
}
