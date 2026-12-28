// Puts a marked place into the message being written, the way T3's own browser comments do.
import { readComposerImageBytes } from "~/components/chat/composerAttachmentFiles";
import { useComposerDraftStore } from "~/composerDraftStore";
import { capturePreviewAnnotationScreenshot } from "~/lib/previewAnnotation";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";

import type { FoyerMark } from "./types";

type Store = ReturnType<typeof useComposerDraftStore.getState>;
type Target = Parameters<Store["addPreviewAnnotation"]>[0];
type Annotation = Parameters<Store["addPreviewAnnotation"]>[1];

/** False in the stand-in for this file. */
export const takesMarks = () => true;

/** The file that is open in the panel beside a chat. A page of a PDF does not name it. */
export function openFileOf(target: unknown): string | null {
  if (typeof target !== "object" || target === null) return null;
  const { byThreadKey } = useRightPanelStore.getState();
  const surface = selectActiveRightPanelSurface(byThreadKey, target as Parameters<typeof selectActiveRightPanelSurface>[1]);
  return surface?.kind === "file" ? surface.relativePath : null;
}

/** Returns false when T3 did not take the picture, for one because the message is full. */
export async function addMark(target: unknown, mark: FoyerMark): Promise<boolean> {
  const id = crypto.randomUUID();
  const annotation = {
    id,
    pageUrl: mark.source,
    pageTitle: mark.title,
    comment: `${mark.comment}\n[${mark.place}]`,
    regions: [{ id, rect: mark.rect }],
    elements: [],
    strokes: [],
    styleChanges: [],
    createdAt: new Date().toISOString(),
    screenshot: mark.picture,
  } as unknown as Annotation;
  const store = useComposerDraftStore.getState();
  const taken = capturePreviewAnnotationScreenshot(annotation);
  if (taken.status === "failed") return false;
  if (taken.status === "captured") {
    const { file } = taken;
    await readComposerImageBytes(file);
    const added = store.addImage(target as Target, {
      id,
      type: "image",
      file,
      name: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      previewUrl: mark.picture!.dataUrl,
    } as Parameters<Store["addImage"]>[1]);
    if (!added) return false;
  }
  store.addPreviewAnnotation(target as Target, annotation);
  return true;
}
