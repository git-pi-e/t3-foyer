// Browser tabs and phone or simulator screens, for Fleet.
import { getMessages } from "gt-react";

import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { readActivePreviewSessions } from "~/previewStateStore";
import { deviceEnvironment, renewDeviceHubAccess } from "~/state/device";
import { readPreviewStreamAccess } from "~/state/previewStream";

import type { FleetScreens } from "./fleetTypes";

type Machine = Parameters<typeof readPreviewStreamAccess>[0];

export function fleetScreens(): FleetScreens | null {
  return {
    previews: readActivePreviewSessions,
    runtimeId: previewRuntimeTabId,
    loadBrowser: async () => {
      const stream = await import("@t3tools/client-runtime/preview/server-browser-stream");
      return {
        access: (environmentId: Machine) => readPreviewStreamAccess(environmentId, false),
        painter: stream.createPreviewFramePainter,
        connect: stream.createPreviewStreamClient,
      };
    },
    devices: { state: deviceEnvironment.state },
    deviceAccess: renewDeviceHubAccess,
    loadDevice: async () => {
      const [session, resolve] = await Promise.all([
        import("~/components/device/deviceStreamSession"),
        getMessages(),
      ]);
      return { fleetStream: session.deviceStreamSessionAtom, resolve };
    },
  };
}
