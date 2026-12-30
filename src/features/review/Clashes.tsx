// Watches the open thread and the agents it started for two of them changing the same file.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { allActs, nameOf, type FileAct } from "../../core/activity";
import { clashes, type AgentActs } from "../../core/clash";
import { useConfig } from "../../core/config";
import { when } from "../../core/format";
import { useOpenFile, useSettled, useToolCalls } from "../../host/activity";
import { useSubagents } from "../../host/family";
import type { FoyerThreadRef } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import { Icon, Popover, toast, useNow } from "../../ui/kit";
import { PATIENCE, SETTLE, useOneLook } from "./one-look";

/** Each one is a live connection to its thread, so the oldest are left out. */
const MOST_AGENTS = 24;
const RECENT = 30 * 60_000;

function Probe({
  agent,
  name,
  root,
  onActs,
  onRead,
}: {
  readonly agent: FoyerThreadRef;
  readonly name: string;
  readonly root: string;
  readonly onActs: (id: string, name: string, acts: ReadonlyArray<FileAct>) => void;
  /** For an agent that has ended: called once all of it is seen, so that the connection can go. */
  readonly onRead: ((id: string) => void) | null;
}) {
  const { calls } = useToolCalls(agent);
  const acts = useMemo(() => allActs(calls, root), [calls, root]);
  useEffect(() => onActs(agent.id, name, acts), [agent.id, name, acts, onActs]);
  const settled = useSettled(agent);
  useEffect(() => {
    if (onRead === null) return;
    const timer = setTimeout(() => onRead(agent.id), settled ? SETTLE : PATIENCE);
    return () => clearTimeout(timer);
  }, [onRead, settled, agent.id]);
  return null;
}

export function ClashWatch({ thread, root }: { readonly thread: FoyerThreadRef; readonly root: string }) {
  const { features } = useConfig();
  return features.clashWarnings && root !== "" ? <Watch thread={thread} root={root} /> : null;
}

function Watch({ thread, root }: { readonly thread: FoyerThreadRef; readonly root: string }) {
  const now = useNow();
  const subagents = useSubagents(thread);
  const openFile = useOpenFile();
  const [seen, setSeen] = useState<ReadonlyMap<string, AgentActs>>(new Map());
  const onActs = useCallback((id: string, name: string, acts: ReadonlyArray<FileAct>) => {
    setSeen((before) => {
      // T3 folds the steps of a finished turn away, so what was seen before then is kept.
      const known = before.get(id)?.acts ?? [];
      const keys = new Set(known.map(({ key }) => key));
      const fresh = acts.filter(({ key }) => !keys.has(key));
      if (fresh.length === 0 && before.get(id)?.name === name) return before;
      return new Map(before).set(id, { id, name, acts: [...known, ...fresh].slice(-500) });
    });
  }, []);
  const recent = subagents
    .filter(({ endedAt }) => endedAt === null || now - endedAt < RECENT)
    .slice(0, MOST_AGENTS);
  // What an agent did is kept in `seen`, so one that has ended needs only one look.
  const { watched, onRead } = useOneLook(recent);
  const found = useMemo(() => clashes([...seen.values()], now), [seen, now]);

  const told = useRef(new Set<string>());
  useEffect(() => {
    for (const { key, path, at, agents } of found) {
      if (told.current.has(key)) continue;
      told.current.add(key);
      // A thread opened later shows its old ones in the header only.
      if (Date.now() - at < 60_000) toast(`${agents[0]} and ${agents[1]} both changed ${nameOf(path)}.`);
    }
  }, [found]);
  return (
    <>
      {/* Without a second agent there is nothing to compare, so the thread itself is not read either. */}
      {/* T3 has this thread loaded for the chat, so reading it opens no connection of its own. */}
      {recent.length > 0 ? <Probe agent={thread} name="The main agent" root={root} onActs={onActs} onRead={null} /> : null}
      {watched.map((agent) => (
        <Boundary key={agent.id} name="same file watch">
          <Probe agent={agent} name={agent.name} root={root} onActs={onActs} onRead={agent.endedAt === null ? null : onRead} />
        </Boundary>
      ))}
      {found.length > 0 ? (
        <Popover
          className="fy-panel"
          trigger={(button) => (
            <button
              type="button"
              data-slot="button"
              className="fy-button fy-button-pill fy-header-pill fy-clash"
              title="Two agents changed the same file"
              aria-label="Two agents changed the same file"
              {...button}
            >
              <Icon name="warning" size={15} />
              <span>Same file</span>
              <em>{found.length}</em>
            </button>
          )}
        >
          {(close) => (
            <>
              <h2>Changed by two agents</h2>
              <p className="fy-faint">Within five minutes of each other. The later change may have undone the earlier one.</p>
              <ul className="fy-files">
                {found.map(({ key, path, at, agents }) => (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        openFile(thread, path);
                      }}
                    >
                      <Icon name="file" size={15} />
                      <span className="fy-row-text">
                        <strong>{path}</strong>
                        <span>
                          {agents[0]}, then {agents[1]} · {when(at, now)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Popover>
      ) : null}
    </>
  );
}
