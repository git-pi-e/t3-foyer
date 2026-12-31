// Picture files into drawings, and drawings into a picture for an agent.
import { around, clamp, grown, middleOf } from "../geometry";
import type { Point } from "../types";
import { byOrder } from "./drawings";
import { add, created } from "./edits";
import type { InkInside } from "./ink";
import { marginOf, paintRecord } from "./paint";
import type { ImageRecord, InkRecord } from "./records";

const TYPES = ["image/png", "image/jpeg", "image/webp"];
/** The longer side of a stored picture and of one for an agent, in pixels. */
const STORED = 2_560;
const SENT = 1_920;

function canvasOf(w: number, h: number) {
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
  return { canvas, context: canvas.getContext("2d")! };
}

async function readPicture(file: File) {
  const bitmap = await createImageBitmap(file);
  const by = Math.min(1, STORED / Math.max(bitmap.width, bitmap.height));
  const { canvas, context } = canvasOf(bitmap.width * by, bitmap.height * by);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { src: canvas.toDataURL("image/webp", 0.94), w: canvas.width, h: canvas.height };
}

/** Adds them at a point or in the middle of the view, each a little further than the one before. */
export async function addPictures(ink: InkInside, files: ReadonlyArray<File>, at: Point | null) {
  const { actions, camera } = ink.canvas;
  const wanted = files.filter(({ type }) => TYPES.includes(type));
  if (wanted.length === 0) return actions.notify("Only PNG, JPEG and WebP pictures can go on the canvas.");
  ink.start();
  ink.finish();
  const { w, h } = camera.size();
  const { z } = camera.view();
  const middle = at ?? middleOf(camera.seen());
  const read = await Promise.allSettled(wanted.map(readPicture));
  const records = read.flatMap((result, index): ReadonlyArray<ImageRecord> => {
    if (result.status === "rejected") return [];
    const { src, ...size } = result.value;
    const by = Math.min(1, (w * 0.55) / size.w, (h * 0.55) / size.h) / z;
    const box = { w: size.w * by, h: size.h * by };
    const place = { x: middle.x - box.w / 2 + (index * 28) / z, y: middle.y - box.h / 2 + (index * 28) / z };
    return [{ ...created<ImageRecord>(ink, { kind: "image", ...place, ...box, angle: 0, src }), order: ink.top() + index }];
  });
  if (records.length > 0) add(ink, records);
  const broken = wanted.filter((_, index) => read[index]!.status === "rejected").map(({ name }) => name);
  if (broken.length > 0) actions.notify(`${broken.join(", ")} could not be opened.`);
}

export function choosePictures(ink: InkInside) {
  const field = Object.assign(document.createElement("input"), { type: "file", accept: TYPES.join(), multiple: true });
  field.onchange = () => void addPictures(ink, [...(field.files ?? [])], null);
  field.click();
}

/** A PNG in the colours of the board, at twice the size, or null when it cannot be made. */
export async function pictureOf(ink: InkInside, records: ReadonlyArray<InkRecord>): Promise<Blob | null> {
  const box = around(records.map((record) => grown(ink.boxOfRecord(record), 12 + marginOf(record))));
  if (!box) return null;
  // One that cannot be loaded is left out.
  const loads = records.map((record) => (record.kind === "image" ? ink.picture(record.src).decode() : undefined));
  const loaded = await Promise.allSettled(loads);
  const by = clamp(SENT / Math.max(box.w, box.h), 0.01, 2);
  const brush = { ...ink.brush(by), editing: null };
  const { canvas, context } = canvasOf(box.w * by, box.h * by);
  context.fillStyle = brush.palette.bg;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(by, by);
  context.translate(-box.x, -box.y);
  const shown = records.filter((_, index) => loaded[index]!.status === "fulfilled");
  for (const record of shown.sort(byOrder)) paintRecord(context, record, brush);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
