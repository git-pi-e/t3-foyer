// Browser tabs and phone or simulator screens, for Fleet.
import { getMessages } from "gt-react";

import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { readActivePreviewSessions } from "~/previewStateStore";
import type { appAtomRegistry } from "~/rpc/atomRegistry";
import { deviceEnvironment, renewDeviceHubAccess } from "~/state/device";
import { readPreviewStreamAccess } from "~/state/previewStream";

import type { BrowserStream, DeviceViewer, FleetDevices, FleetPreview, FleetResult, FleetScreens } from "./fleetTypes";

type Machine = Parameters<typeof readPreviewStreamAccess>[0];
type Readable<A> = Parameters<typeof appAtomRegistry.get<A>>[0];
type State = Parameters<typeof deviceEnvironment.state>[0];

/** T3 marks its ids with types of their own. The canvas reads them as plain text and hands them back unchanged. */
const plain = <A>(value: unknown) => value as A;

export function fleetScreens(): FleetScreens | null {
  deviceEnvironment.state satisfies (target: State) => Readable<FleetResult<FleetDevices | null>>;
  return {
    previews: readActivePreviewSessions satisfies () => Readonly<Record<string, FleetPreview>>,
    runtimeId: plain(previewRuntimeTabId),
    loadBrowser: async () => {
      const stream = await import("@t3tools/client-runtime/preview/server-browser-stream");
      return plain<BrowserStream>({
        access: (environmentId: Machine) => readPreviewStreamAccess(environmentId, false),
        painter: stream.createPreviewFramePainter,
        connect: stream.createPreviewStreamClient,
      });
    },
    devices: { state: plain(deviceEnvironment.state) },
    deviceAccess: plain(renewDeviceHubAccess),
    loadDevice: async () => {
      const [session, resolve] = await Promise.all([
        import("~/components/device/deviceStreamSession"),
        getMessages(),
      ]);
      return plain<DeviceViewer>({ fleetStream: session.deviceStreamSessionAtom, resolve });
    },
  };
}
