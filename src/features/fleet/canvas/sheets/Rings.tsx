// What is left of each provider account, as rings for the header and the usage sheet.
import { useMemo, type CSSProperties } from "react";

import { until } from "../../../../core/format";
import { Icon, useNow } from "../../../../ui/kit";
import { useBoard, useCanvas } from "../context";
import { readAccounts, toneOf, type Account, type Source } from "./limits";

const sameSources = (a: ReadonlyArray<Source>, b: ReadonlyArray<Source>) =>
  a.length === b.length && a.every(({ machine, server }, index) => machine === b[index]!.machine && server === b[index]!.server);

export function useAccounts(): ReadonlyArray<Account> {
  const { api } = useCanvas();
  // feed.ts follows what each machine says about itself, so the board changes with it.
  const sources = useBoard(
    ({ model }) =>
      [...model.machines.values()].flatMap(({ id, name, online }) => {
        const server = online ? api.store.get(api.config.configValueAtom(id)) : null;
        return server ? [{ machine: name, server }] : [];
      }),
    sameSources,
  );
  return useMemo(() => readAccounts(sources), [sources]);
}

/** The theme's own colours say that little is left. Until then it is the provider's. */
export function Ring({ account, size = 24 }: { readonly account: Account; readonly size?: number }) {
  const { api } = useCanvas();
  const now = useNow();
  const { driver, provider, name, accent, limits, why } = account;
  const limit = limits[0];
  const logo = api.providerIcons?.[driver]?.svg;
  const title = [
    `${provider}, ${name}`,
    limit ? `${Math.round(limit.left)}% left, ${limit.label}` : why,
    limit?.resetsAt && limit.resetsAt > now ? `resets ${until(limit.resetsAt, now)}` : null,
  ];
  const style = { width: size, height: size, "--ring": accent } as CSSProperties;
  return (
    <span className="fc-ring" title={title.filter(Boolean).join("\n")} data-tone={limit && toneOf(limit.left)} style={style}>
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="14" data-empty={!limit || undefined} />
        {limit ? <circle cx="16" cy="16" r="14" pathLength="100" strokeDasharray={`${limit.left} 100`} /> : null}
      </svg>
      {logo ? <span className="fc-logo" dangerouslySetInnerHTML={{ __html: logo }} /> : <b>{provider.slice(0, 1)}</b>}
    </span>
  );
}

export function Rings({ most }: { readonly most: number }) {
  const accounts = useAccounts();
  if (accounts.length === 0) return <Icon name="chart" />;
  return (
    <span className="fc-rings">
      {accounts.slice(0, most).map((account) => (
        <Ring key={account.key} account={account} />
      ))}
      {accounts.length > most ? <small>+{accounts.length - most}</small> : null}
    </span>
  );
}
