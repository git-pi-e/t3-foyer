// Draw a box on a picture, PDF or page anywhere in the window, and say what should change.
// The cut-out and the note go into the message being written, as T3's own browser comments do.
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { createPortal } from "react-dom";

import { useConfig } from "../../core/config";
import { addMark, openFileOf, takesMarks } from "../../host/draft";
import type { FoyerMark, FoyerRect } from "../../host/types";
import type { ComposerProps } from "../../slots/props";
import { Button, Icon, toast } from "../../ui/kit";

let marking = false;
const listeners = new Set<() => void>();
const setMarking = (next: boolean) => {
  marking = next;
  for (const listener of listeners) listener();
};
const useMarking = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => marking,
  );

interface Target {
  /** Where the message is kept: a thread, a draft, or a queued message that is being changed. */
  readonly draft: ComposerProps["composerDraftTarget"];
  readonly thread: ComposerProps["routeThreadRef"];
}

// The composers on screen, by the name their address has. A side chat has one of its own.
const targets = new Map<string, Target>();

export function rememberTarget(slotProps: Record<string, unknown>) {
  const { composerDraftTarget: draft, routeThreadRef: thread } = slotProps as unknown as ComposerProps;
  const name = typeof draft === "string" && !draft.startsWith("queued-edit:") ? draft : thread.threadId;
  targets.delete(name);
  targets.set(name, { draft, thread });
  if (targets.size > 20) targets.delete(targets.keys().next().value!);
}

/** The message on the open page, which its address names. The desktop app keeps that part behind a #. */
function currentTarget(): Target | undefined {
  const address = `${window.location.pathname}${window.location.hash}`;
  return [...targets].findLast(([name]) => name !== "" && (address.includes(encodeURIComponent(name)) || address.includes(name)))?.[1];
}

export function startMark() {
  if (!takesMarks()) return;
  if (currentTarget() === undefined) {
    toast("Open a chat first, so the note has somewhere to go.");
    return;
  }
  setMarking(true);
}

export function MarkButton() {
  const { features } = useConfig();
  if (!features.boxComments || !takesMarks()) return null;
  return (
    <button
      type="button"
      data-slot="button"
      // It starts something, where its neighbours open lists.
      className="fy-button fy-button-pill fy-header-pill fy-header-action"
      data-icon="mark"
      data-fits="few"
      title="Mark a place on a picture, PDF or page (⌘⌥X)"
      onClick={startMark}
    >
      <Icon name="mark" size={15} />
      <span>Mark</span>
    </button>
  );
}

export function MarkHost() {
  return useMarking() ? <Marker onClose={() => setMarking(false)} /> : null;
}

type Source = HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | HTMLIFrameElement | HTMLElement;
const PICTURES = "img, canvas, video, iframe, webview";
const LARGEST = 1_440;
const MARGIN = 48;

/** What is drawn under the middle of the box. */
function sourceAt(box: FoyerRect, marker: HTMLDialogElement): Source | null {
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  // While the marker is open the browser takes the rest of the page out of reach, also for this question.
  marker.close();
  const under = document
    .elementsFromPoint(x, y)
    .filter((element) => !element.matches("html, body, main") && !element.closest(".fy-mark, .fy-wall"));
  marker.showModal();
  const covers = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return rect.left <= x && rect.right >= x && rect.top <= y && rect.bottom >= y;
  };
  const direct = under.find((element) => element.matches(PICTURES));
  if (direct) return direct as Source;
  // A picture can sit under a transparent layer that takes the clicks, such as the text of a PDF.
  const near = under.slice(0, 6).flatMap((element) => [...element.querySelectorAll(PICTURES)]).find(covers);
  return (near ?? under[0] ?? null) as Source | null;
}

const naturalSize = (source: Source): readonly [number, number] =>
  source instanceof HTMLImageElement
    ? [source.naturalWidth, source.naturalHeight]
    : source instanceof HTMLVideoElement
      ? [source.videoWidth, source.videoHeight]
      : source instanceof HTMLCanvasElement
        ? [source.width, source.height]
        : [0, 0];

/** Where the whole picture would lie. One that is fitted into its frame leaves bars, and one that covers it sticks out. */
function pixelsRect(source: Source): DOMRect {
  const rect = source.getBoundingClientRect();
  const [width, height] = naturalSize(source);
  const fit = getComputedStyle(source).objectFit;
  if (!["contain", "cover", "scale-down"].includes(fit) || width === 0 || height === 0) return rect;
  const ratios = [rect.width / width, rect.height / height];
  const scale = fit === "cover" ? Math.max(...ratios) : Math.min(...ratios, fit === "scale-down" ? 1 : Infinity);
  const [w, h] = [width * scale, height * scale];
  return new DOMRect(rect.left + (rect.width - w) / 2, rect.top + (rect.height - h) / 2, w, h);
}

async function cutOut(source: Source, box: FoyerRect): Promise<FoyerMark["picture"]> {
  const drawable =
    source instanceof HTMLImageElement || source instanceof HTMLCanvasElement || source instanceof HTMLVideoElement;
  const [width, height] = naturalSize(source);
  if (!drawable || width === 0 || height === 0) return null;
  const bounds = pixelsRect(source);
  const frame = source.getBoundingClientRect();
  const left = Math.max(bounds.left, frame.left, box.x - MARGIN);
  const top = Math.max(bounds.top, frame.top, box.y - MARGIN);
  const right = Math.min(bounds.right, frame.right, box.x + box.width + MARGIN);
  const bottom = Math.min(bounds.bottom, frame.bottom, box.y + box.height + MARGIN);
  if (right - left < 1 || bottom - top < 1) return null;
  // Cut from the picture's own pixels, so a small preview still gives a sharp cut-out.
  const zoom = width / bounds.width;
  const scale = Math.min(Math.max(1, zoom), LARGEST / Math.max(right - left, bottom - top));
  const [w, h] = [right - left, bottom - top].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];
  // A canvas that has held another address's pixels gives nothing back, so each try gets a new one.
  const paint = (pixels: CanvasImageSource): string => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const pen = canvas.getContext("2d")!;
    pen.drawImage(
      pixels,
      (left - bounds.left) * zoom,
      (top - bounds.top) * zoom,
      (right - left) * zoom,
      (bottom - top) * zoom,
      0,
      0,
      w,
      h,
    );
    // This is part of a picture for the agent, so its colours do not follow the theme.
    for (const [colour, line] of [["#fff", 6], ["#e11d48", 3]] as const) {
      pen.strokeStyle = colour;
      pen.lineWidth = line;
      pen.strokeRect((box.x - left) * scale, (box.y - top) * scale, box.width * scale, box.height * scale);
    }
    return canvas.toDataURL("image/png");
  };
  const dataUrl = await drawn(source, paint);
  return dataUrl === null
    ? null
    : {
        dataUrl,
        width: w,
        height: h,
        cropRect: { x: left - bounds.left, y: top - bounds.top, width: right - left, height: bottom - top },
      };
}

async function drawn(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  paint: (pixels: CanvasImageSource) => string,
): Promise<string | null> {
  try {
    return paint(source);
  } catch {
    // The browser keeps the pixels of another address to itself, but T3's own files can be fetched again.
    const address = source instanceof HTMLImageElement ? source.currentSrc || source.src : "";
    if (address === "") return null;
    const answer = await fetch(address);
    return answer.ok ? paint(await createImageBitmap(await answer.blob())) : null;
  }
}

const lastPart = (address: string) => {
  try {
    return decodeURIComponent(new URL(address, window.location.href).pathname.split("/").at(-1) ?? "");
  } catch {
    return "";
  }
};

function describe(
  source: Source | null,
  box: FoyerRect,
  file: string | null,
): Pick<FoyerMark, "title" | "source" | "place" | "rect"> {
  const bounds = source ? (source.matches(PICTURES) ? pixelsRect(source) : source.getBoundingClientRect()) : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const rect = {
    x: Math.max(0, Math.round(box.x - bounds.left)),
    y: Math.max(0, Math.round(box.y - bounds.top)),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
  const address = source?.getAttribute("src") ?? "";
  const shown = source?.closest("[aria-label], [title]");
  const own =
    source?.getAttribute("alt")?.trim() ||
    source?.getAttribute("title")?.trim() ||
    source?.getAttribute("aria-label")?.trim() ||
    (/^(blob|data):/.test(address) ? "" : lastPart(address)) ||
    shown?.getAttribute("aria-label")?.trim() ||
    "the open page";
  const holder = file !== null && source?.closest("[data-workspace-area='panel']") ? file : null;
  const name = holder === null || own.includes(lastPart(holder)) ? own : `${holder}, ${own}`;
  const [width] = source ? naturalSize(source) : [0];
  const zoom = width > 0 ? width / bounds.width : 1;
  const px = (value: number) => Math.round(value * zoom);
  const text = source && !source.matches(PICTURES) ? (source as HTMLElement).innerText?.replace(/\s+/g, " ").trim().slice(0, 160) : "";
  return {
    title: name.slice(0, 120),
    source: /^(blob|data):/.test(address) || address === "" ? name.slice(0, 300) : address.slice(0, 1_000),
    place:
      `${name.slice(0, 120)}, box at ${px(rect.x)}, ${px(rect.y)}, size ${px(rect.width)} × ${px(rect.height)} ` +
      `in ${px(bounds.width)} × ${px(bounds.height)}${text ? `, over “${text}”` : ""}`,
    rect,
  };
}

function Marker({ onClose }: { readonly onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ readonly x: number; readonly y: number } | null>(null);
  const [box, setBox] = useState<FoyerRect | null>(null);
  const [done, setDone] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const target = useRef(currentTarget());
  // React listens on the element a portal goes into, so events can be stopped there and still reach the marker.
  const [host] = useState(() => document.createElement("div"));
  useLayoutEffect(() => {
    document.body.append(host);
    const element = dialog.current;
    // The browser's top layer keeps this above T3's own dialogs, such as an enlarged picture.
    if (element && !element.open) element.showModal();
    // T3 closes a dialog of its own on a press outside it, and every press here is one.
    const hush = (event: Event) => event.stopPropagation();
    const kinds = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "touchstart", "focusin", "keydown"] as const;
    for (const kind of kinds) host.addEventListener(kind, hush);
    // An open dialog of T3 hides everything beside it from screen readers, and this lies in front of it.
    const seen = new MutationObserver(() => {
      if (host.hasAttribute("aria-hidden")) host.removeAttribute("aria-hidden");
    });
    seen.observe(host, { attributes: true, attributeFilter: ["aria-hidden"] });
    return () => {
      seen.disconnect();
      for (const kind of kinds) host.removeEventListener(kind, hush);
      element?.close();
      host.remove();
    };
  }, [host]);

  const drag = (event: PointerEvent) => {
    const from = start.current;
    if (!from) return null;
    const [x, y] = [Math.max(0, Math.min(event.clientX, window.innerWidth)), Math.max(0, Math.min(event.clientY, window.innerHeight))];
    const next = { x: Math.min(from.x, x), y: Math.min(from.y, y), width: Math.abs(from.x - x), height: Math.abs(from.y - y) };
    setBox(next);
    return next;
  };
  const add = async () => {
    if (!box || busy || comment.trim() === "") return;
    setBusy(true);
    const { draft, thread } = target.current!;
    const source = sourceAt(box, dialog.current!);
    const picture = source ? await cutOut(source, box).catch(() => null) : null;
    const added = await addMark(draft, { ...describe(source, box, openFileOf(thread)), comment: comment.trim(), picture }).catch(() => false);
    if (!added) {
      setBusy(false);
      toast("T3 did not take the note. The message may already hold as many pictures as it can.");
      return;
    }
    if (!picture && source?.matches(PICTURES)) toast("Added where the box is, without a picture. This page keeps its pixels to itself.");
    onClose();
  };
  const below = box ? box.y + box.height + 170 < window.innerHeight : true;
  return createPortal(
    <dialog
      ref={dialog}
      className="fy-mark"
      aria-label="Mark a place"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        className="fy-mark-surface"
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary || busy) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = { x: event.clientX, y: event.clientY };
          setDone(false);
          setBox(null);
        }}
        onPointerMove={drag}
        onPointerCancel={() => {
          start.current = null;
          setBox(null);
        }}
        onPointerUp={(event) => {
          const next = drag(event);
          start.current = null;
          if (next && next.width >= 8 && next.height >= 8) setDone(true);
          else setBox(null);
        }}
      />
      {box ? (
        <div className="fy-mark-box" style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />
      ) : (
        <p className="fy-mark-hint">
          Drag a box over a picture, PDF or page <kbd>Esc</kbd>
        </p>
      )}
      {box && done ? (
        <form
          className="fy-mark-note"
          style={{
            left: Math.max(12, Math.min(box.x, window.innerWidth - 372)),
            ...(below
              ? { top: box.y + box.height + 10 }
              : { bottom: Math.max(12, Math.min(window.innerHeight - box.y + 10, window.innerHeight - 170)) }),
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <textarea
            autoFocus
            rows={3}
            aria-label="What should change here?"
            placeholder="What should change here?"
            value={comment}
            onChange={(event) => setComment(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void add();
            }}
          />
          <div className="fy-actions">
            <Button look="quiet" onClick={onClose}>
              Cancel
            </Button>
            <Button look="solid" type="submit" disabled={busy || comment.trim() === ""}>
              Add to message
            </Button>
          </div>
        </form>
      ) : null}
    </dialog>,
    host,
  );
}
