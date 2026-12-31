// A web page that runs on one of the machines, in a frame.
import { useEffect, useRef, useState } from "react";

import type { FleetPorts } from "../../../../host/fleetTypes";
import { useBoard, useCanvas, useLive } from "../context";
import { partsOf } from "../ids";
import { Act } from "../parts";
import type { Machine, PreviewTile, SavedBoard, TileProps } from "../types";
import { readAddress, shortAddress, suggestions, wayTo, type Way } from "./addresses";
import { Item } from "./pieces";

/** How long a server gets for its first word, in milliseconds. */
const PATIENCE = 8_000;
const MOST_RECENT = 16;

interface Shown {
  readonly page?: Way;
  readonly fault?: string;
  readonly isLoading?: true;
}

/** Whether something is there. It asks for the head alone, so the frame is the only one to load the page. Any answer counts, also a refusal. */
const answers = (url: string) =>
  fetch(url, { method: "HEAD", mode: "no-cors", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(PATIENCE) }).then(
    () => true,
    () => false,
  );

async function find(url: URL, machine: Machine | null, ports: FleetPorts | null): Promise<Shown> {
  try {
    const page = await wayTo(url, machine, ports);
    return (await answers(page.url)) ? { page } : { fault: `Nothing answers at ${url.host}. Is the server running?` };
  } catch (error) {
    return { fault: error instanceof Error ? error.message : "This page could not be loaded." };
  }
}

const remember = (url: string, env: string) => ({ recentPreviews }: SavedBoard) => ({
  recentPreviews: [{ url, env, at: Date.now() }, ...recentPreviews.filter((entry) => entry.url !== url || entry.env !== env)].slice(0, MOST_RECENT),
});

export function PreviewBody({ tile, card }: TileProps<PreviewTile>) {
  const { api, store, tiles } = useCanvas();
  const { id, owner, frame } = tile;
  const machineId = partsOf(owner ?? frame ?? "")?.[0] ?? null;
  const machine = useBoard(({ model }) => model.machines.get(machineId ?? "") ?? null);
  const saved = useBoard((state) => (owner ? state.saved.previews[owner] : tile.url) ?? "");
  const recent = useBoard((state) => state.saved.recentPreviews);
  const [text, setText] = useState(saved);
  const [{ page, fault, isLoading }, setShown] = useState<Shown>({});
  const newest = useRef(0);
  const isReady = machineId === null || machine?.online === true;
  // The thread is only read while there is something to choose, because it can be long and change often.
  const isChoosing = isReady && !page && !isLoading;
  const detail = useLive(`detail ${card?.id} ${isChoosing}`, () => (isChoosing && card && !card.bare ? api.detail.threadAtom(card.ref) : null));
  const offers = isChoosing ? suggestions(detail ?? null, recent, machineId) : [];
  const best = offers[0]?.url;

  const load = async (address: string) => {
    // Only the newest press counts.
    const mine = ++newest.current;
    const url = readAddress(address);
    if (typeof url === "string") return setShown((now) => ({ ...(now.page && { page: now.page }), fault: url }));
    setText(url.href);
    setShown({ isLoading: true });
    if (owner) store.save(({ previews }) => ({ previews: { ...previews, [owner]: url.href } }));
    else tiles.change(id, { url: url.href });
    store.save(remember(url.href, machineId ?? "local"));
    const next = await find(url, machine, api.ports?.() ?? null);
    if (mine === newest.current) setShown(next);
  };

  // The saved address loads by itself, once its machine is there.
  useEffect(() => {
    if (isReady && saved !== "") void load(saved);
    return () => {
      newest.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady]);

  const place = machine?.name ?? "this computer";
  const word = !isReady ? `${place} is offline.` : isLoading ? "Loading…" : (fault ?? (page ? page.note : `Shows a page that runs on ${place}.`));
  const isSame = page !== undefined && text === saved;
  return (
    <>
      <form
        className="fc-top-row"
        onSubmit={(event) => {
          event.preventDefault();
          void load(text.trim() || (best ?? ""));
        }}
      >
        <input
          className="fc-field"
          value={text}
          spellCheck={false}
          autoComplete="off"
          inputMode="url"
          aria-label="Address"
          placeholder={best ?? "localhost:5173"}
          onChange={(event) => setText(event.target.value)}
        />
        <Act type="submit" icon={isSame ? "refresh" : "arrow"} size={14} label={isSame ? "Load the page again" : "Load this address"} disabled={!isReady} />
      </form>
      {word ? (
        <p className="fc-hint" role="status" data-tone={fault && isReady ? "bad" : undefined}>
          {word}
        </p>
      ) : null}
      {page ? (
        <iframe src={page.url} title={`Page at ${page.url}`} sandbox="allow-scripts allow-forms allow-same-origin" referrerPolicy="no-referrer" />
      ) : (
        <ul className="fc-offers">
          {offers.map(({ url, why }) => (
            <Item key={url} title={url} hint={why} onClick={() => void load(url)}>
              <span className="fc-cut">{shortAddress(url)}</span>
            </Item>
          ))}
        </ul>
      )}
    </>
  );
}
