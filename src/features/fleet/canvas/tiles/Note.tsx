// Text, a checklist and pictures. The first textarea of a note is its text.
import { useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";

import { useCanvas } from "../context";
import { Act } from "../parts";
import type { NoteTile, Task, TileProps } from "../types";
import { isPhoto, PHOTO_TYPES, toPhoto } from "./photos";

const EMPTY: Task = { text: "", done: false };
/** The text, then the line of each item. */
const FIELDS = "textarea, .fc-tasks input:not([type=checkbox])";

export function NoteBody({ tile }: TileProps<NoteTile>) {
  const { tiles, store, actions } = useCanvas();
  const { id, text, tasks, photos } = tile;
  const [large, setLarge] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const change = (part: Partial<Pick<NoteTile, "text" | "tasks" | "photos">>) => tiles.change(id, part, "later");
  const edit = (index: number, part: Partial<Task>) => change({ tasks: tasks.with(index, { ...tasks[index]!, ...part }) });
  /** Changes the list, and then puts the cursor into one of the note's fields. */
  const relist = (next: ReadonlyArray<Task>, field: number) => {
    flushSync(() => change({ tasks: next }));
    page.current?.querySelectorAll<HTMLElement>(FIELDS)[field]?.focus();
  };
  const add = (index: number) => relist(tasks.toSpliced(index, 0, EMPTY), index + 1);
  const remove = (index: number) => relist(tasks.toSpliced(index, 1), index);
  const onKey = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    const removes = event.key === "Backspace" && event.currentTarget.value === "";
    if (event.nativeEvent.isComposing || (event.key !== "Enter" && !removes)) return;
    event.preventDefault();
    if (removes) remove(index);
    else add(index + 1);
  };

  const photosNow = () => {
    const now = store.get().saved.tiles[id];
    return now?.type === "note" ? now.photos : [];
  };
  const addPhotos = async (files: ReadonlyArray<File>) => {
    for (const file of files) {
      try {
        const address = await toPhoto(file);
        change({ photos: [...photosNow(), address] });
        if (store.flush()) continue;
        tiles.change(id, { photos: photosNow().filter((photo) => photo !== address) });
        actions.notify("This browser has no room left for the picture, so the note stays without it.");
      } catch (error) {
        actions.notify(error instanceof Error ? error.message : "This picture could not be added.");
      }
    }
  };
  const take = (event: { readonly preventDefault: () => void }, { files }: DataTransfer) => {
    const pictures = [...files].filter(({ type }) => type.startsWith("image/"));
    if (pictures.length === 0) return;
    event.preventDefault();
    void addPhotos(pictures);
  };

  return (
    <div className="fc-note" onPaste={(event) => take(event, event.clipboardData)} onDrop={(event) => take(event, event.dataTransfer)}>
      <div ref={page} className="fc-page">
        <textarea value={text} spellCheck placeholder="Write a note" aria-label="Note" onChange={(event) => change({ text: event.target.value })} />
        {tasks.length > 0 ? (
          <ul className="fc-tasks">
            {tasks.map((task, index) => (
              // Lines have no name of their own, and their fields take every value from the note.
              <li key={index} data-done={task.done || undefined}>
                <input type="checkbox" checked={task.done} aria-label={task.text || "Empty item"} onChange={(event) => edit(index, { done: event.target.checked })} />
                <input value={task.text} placeholder="To do" aria-label="Item" onChange={(event) => edit(index, { text: event.target.value })} onKeyDown={(event) => onKey(event, index)} />
                <Act icon="close" size={12} label="Remove this item" onClick={() => remove(index)} />
              </li>
            ))}
          </ul>
        ) : null}
        {photos.some(isPhoto) ? (
          <div className="fc-photos">
            {photos.map((address, index) => {
              if (!isPhoto(address)) return null;
              const isLarge = address === large;
              return (
                <figure key={index}>
                  <button type="button" className="fc-focus" aria-pressed={isLarge} title={isLarge ? "Show it small" : "Show it large"} onClick={() => setLarge(isLarge ? null : address)}>
                    <img src={address} alt={`Picture ${index + 1}`} draggable={false} />
                  </button>
                  <Act icon="close" size={12} label={`Remove picture ${index + 1}`} onClick={() => change({ photos: photos.toSpliced(index, 1) })} />
                </figure>
              );
            })}
          </div>
        ) : null}
      </div>
      <div className="fc-note-tools">
        <Act icon="checklist" size={14} label="Add an item to the checklist" onClick={() => add(tasks.length)} />
        <Act icon="image" size={14} label="Add a picture. You can also paste or drop one." onClick={() => picker.current?.click()} />
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept={PHOTO_TYPES.join(",")}
          onChange={(event) => {
            void addPhotos([...(event.target.files ?? [])]);
            // Choosing the same file again has to count as a change.
            event.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
