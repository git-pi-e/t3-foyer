// The phones and simulators of a thread, which take touches and keys.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import type { DeviceStream, FleetAtom } from "../../../../host/fleetTypes";
import { answerOf, useBoard, useCanvas, useLive } from "../context";
import { clamp } from "../geometry";
import type { ScreenTile, TileProps } from "../types";
import { Screens, View, type Around, type Status } from "./Screen";

interface Device {
  readonly id: string;
  readonly name: string;
  readonly deviceId: string;
  readonly hostId: string;
  readonly platform: string;
  readonly serveSimOnly: boolean;
}

/** Where the pointer is on the picture, from 0 to 1 each way. The picture has empty bands beside it. */
function pointOn(picture: HTMLCanvasElement | HTMLImageElement, { clientX, clientY }: PointerEvent) {
  const { left, top, width, height } = picture.getBoundingClientRect();
  const [w, h] = picture instanceof HTMLImageElement ? [picture.naturalWidth, picture.naturalHeight] : [picture.width, picture.height];
  const share = Math.min(width / (w || 1), height / (h || 1));
  const x = (clientX - left - (width - w * share) / 2) / (w * share);
  const y = (clientY - top - (height - h * share) / 2) / (h * share);
  return { x: clamp(x, 0, 1), y: clamp(y, 0, 1), isInside: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
}

function Picture({ canvas, stream, state }: DeviceStream) {
  const { actions } = useCanvas();
  const holder = useRef<HTMLDivElement>(null);
  const isDown = useRef(false);
  const { mjpegUrl, mjpegGeneration, input } = state;
  const isDrawn = mjpegUrl === null;
  useEffect(() => {
    if (!isDrawn) return;
    holder.current?.append(canvas);
    return () => canvas.remove();
  }, [canvas, isDrawn]);

  // A touch starts on the picture only. Once it has, it may leave the picture and is held at the edge.
  const touch = (event: PointerEvent<HTMLElement>, phase: "begin" | "move" | "end") => {
    const picture = holder.current?.querySelector<HTMLCanvasElement | HTMLImageElement>("canvas, img");
    if (!picture || !input.connected || !event.isPrimary) return;
    const { x, y, isInside } = pointOn(picture, event);
    if (phase === "begin" ? event.button !== 0 || !isInside : !isDown.current) return;
    if (phase === "begin") event.currentTarget.setPointerCapture(event.pointerId);
    isDown.current = phase !== "end";
    stream.sendTouch(phase, x, y);
  };
  // Shortcuts of the app stay with the app, and Shift Escape is the way out. input.ts takes it first while the tile is large.
  const press = (event: KeyboardEvent, phase: "down" | "up") => {
    if (event.key === "Escape" && event.shiftKey) return actions.focus();
    if (event.metaKey || !input.connected) return;
    event.preventDefault();
    stream.sendKey(event.nativeEvent, phase);
  };
  return (
    <div
      ref={holder}
      className="fc-device fc-focus"
      data-keys
      tabIndex={0}
      role="application"
      aria-label="Screen of the device"
      onPointerDown={(event) => touch(event, "begin")}
      onPointerMove={(event) => touch(event, "move")}
      onPointerUp={(event) => touch(event, "end")}
      onPointerCancel={(event) => touch(event, "end")}
      onKeyDown={(event) => press(event, "down")}
      onKeyUp={(event) => press(event, "up")}
    >
      {isDrawn ? null : <img key={mjpegGeneration} src={mjpegUrl} alt="" draggable={false} />}
    </div>
  );
}

function statusOf({ status, hasFrame, mjpegUrl, phoneUnavailable }: DeviceStream["state"]): Status {
  if (status === "error" || phoneUnavailable) return "failed";
  if (!hasFrame && mjpegUrl === null) return "connecting";
  return status === "connecting" ? "again" : "live";
}

function DeviceView({ machine, device, around }: { readonly machine: string; readonly device: Device; readonly around: Around }) {
  const { api } = useCanvas();
  const viewId = useId();
  const [atom, setAtom] = useState<FleetAtom<DeviceStream> | null>(null);
  const [hasFailed, setFailed] = useState(false);
  const { deviceId, hostId, platform, serveSimOnly } = device;
  useEffect(() => {
    let isOver = false;
    const start = async () => {
      const access = await api.deviceAccess!(machine, hostId);
      if (!access) throw new Error("T3 Code gave no access.");
      const { fleetStream, resolve } = await api.loadDevice!();
      if (!isOver) setAtom(fleetStream({ environmentId: machine, hostId, deviceId, platform, access, serveSimOnly, resolve, viewId }));
    };
    start().catch(() => {
      if (!isOver) setFailed(true);
    });
    return () => {
      isOver = true;
    };
  }, [api, machine, hostId, deviceId, platform, serveSimOnly, viewId]);
  // Letting go of the stream is the only way to rest it.
  const live = useLive(`${viewId} ${atom !== null && around.seen}`, () => (around.seen ? atom : null));
  return (
    <View {...around} status={hasFailed ? "failed" : live ? statusOf(live.state) : "connecting"} isViewOnly={!live?.state.input.connected}>
      {live ? <Picture {...live} /> : null}
    </View>
  );
}

export function DeviceBody({ card, seen }: TileProps<ScreenTile>) {
  const { api } = useCanvas();
  const machine = card?.machine ?? "";
  const isOn = useBoard(() => api.devices !== undefined);
  const found = answerOf(useLive(`devices ${machine} ${isOn}`, () => (machine ? api.devices?.state({ environmentId: machine, input: {} }) : null)));
  const devices = (found?.sessions ?? [])
    .filter(({ threadId }) => threadId === card?.ref.threadId)
    .flatMap(({ deviceId, hostId }): ReadonlyArray<Device> => {
      const device = found?.devices?.find((entry) => entry.id === deviceId && entry.hostId === hostId);
      const serveSimOnly = found?.hosts?.find(({ id }) => id === hostId)?.kind === "simlock";
      return device ? [{ id: `${hostId} ${deviceId}`, name: device.name, deviceId, hostId, platform: device.platform, serveSimOnly }] : [];
    });
  return (
    <Screens choices={devices} seen={seen}>
      {(device, around) => <DeviceView machine={machine} device={device} around={around} />}
    </Screens>
  );
}
