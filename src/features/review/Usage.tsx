// How long the open thread's prompt cache stays warm, and what the thread has used, subagents included.
import { useConfig } from "../../core/config";
import { duration } from "../../core/format";
import { cacheState, shortCount, totals } from "../../core/usage";
import type { FoyerThreadRef } from "../../host/types";
import { knowsUsage, useUsage } from "../../host/usage";
import { Popover, useNow } from "../../ui/kit";

export function UsageButton({ thread }: { readonly thread: FoyerThreadRef }) {
  const { features } = useConfig();
  return features.headerUsage && knowsUsage() ? <Usage thread={thread} /> : null;
}

function Usage({ thread }: { readonly thread: FoyerThreadRef }) {
  const usage = useUsage(thread);
  const now = useNow();
  // The header keeps the place, so its labels do not shrink when the numbers arrive.
  if (usage === null) return <span className="fy-header-soon" hidden />;
  if (usage.turns.length === 0 && usage.context === null) return null;
  const { models, own, others, untold, complete } = totals(usage.turns);
  const cache = cacheState(usage.cacheEndsAt, usage.cacheLifetime, now);
  const size = usage.context === null ? "" : shortCount(usage.context);
  const tokens = size || shortCount(own);
  // How long the cache lasts is only news when it is about to end.
  const note = usage.working || (cache.state !== "soon" && cache.state !== "cold") ? "" : cache.state === "cold" ? "cache cold" : `cache ${duration(cache.left)}`;
  const lowerBound = usage.partial || !complete;
  return (
    <Popover
      className="fy-panel fy-usage"
      trigger={(button) => (
        <button
          type="button"
          data-slot="button"
          // A number to read, so it has no button shape until the pointer is on it.
          className="fy-button fy-header-pill fy-header-readout"
          data-cache={usage.working ? "none" : cache.state}
          data-icon="clock"
          data-label="Cache and tokens"
          data-value={note ? `${tokens}, ${note}` : tokens}
          data-fits="icons"
          title="Cache and tokens"
          aria-label={`Cache and tokens: ${tokens} tokens${note && `, ${note}`}`}
          {...button}
        >
          <span>
            {tokens}
            <span className="fy-header-unit"> tokens</span>
            {note ? <small>{note}</small> : null}
          </span>
        </button>
      )}
    >
      {() => (
        <>
          <h2>Cache and tokens</h2>
          <p>
            {usage.working
              ? "The agent is working, which keeps the cache warm."
              : cache.state === "none"
                ? "This agent does not say how long its cache lasts."
                : cache.state === "cold"
                  ? `The cache ran out ${duration(cache.since)} ago. The next message reads ${size || "the whole chat"} again at full price.`
                  : `Warm for ${duration(cache.left)} more. A message sent before then reads the chat from the cache.`}
          </p>
          <table>
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">New</th>
                <th scope="col">Cached</th>
                <th scope="col">Written</th>
              </tr>
            </thead>
            <tbody>
              {models.map(({ model, fresh, cached, output }) => (
                <tr key={model}>
                  <th scope="row">{model}</th>
                  <td>{shortCount(fresh)}</td>
                  <td>{shortCount(cached)}</td>
                  <td>{shortCount(output)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl>
            {usage.context === null ? null : (
              <div>
                <dt>In the chat now</dt>
                <dd>
                  {size}
                  {usage.window ? ` of ${shortCount(usage.window)}` : ""}
                </dd>
              </div>
            )}
            <div>
              <dt>This thread</dt>
              <dd>{shortCount(own)}</dd>
            </div>
            <div>
              <dt>Subagents and compaction</dt>
              <dd>{untold && others === 0 ? "Not reported" : shortCount(others)}</dd>
            </div>
            <div>
              <dt>Together</dt>
              <dd>{shortCount(own + others)}</dd>
            </div>
          </dl>
          {lowerBound ? (
            <p className="fy-faint">
              {usage.partial
                ? "T3 may have sent the counts of recent turns only, so the real sums can be higher."
                : "Some turns came without counts, so the real sums are higher."}
            </p>
          ) : null}
          {untold ? <p className="fy-faint">This agent does not say what its subagents used, so they are not in the sum.</p> : null}
        </>
      )}
    </Popover>
  );
}
