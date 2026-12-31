// The limits of every provider account, nearest to its end first. T3's own page has the rest.
import { DAY, duration, HOUR } from "../../../../core/format";
import { useNow } from "../../../../ui/kit";
import { sameList, useBoard, useCanvas } from "../context";
import { Act } from "../parts";
import { Gauge } from "../tiles/pieces";
import { toneOf, type Account, type Limit } from "./limits";
import { Ring, useAccounts } from "./Rings";
import { SheetFrame } from "./Sheet";

function resetOf({ resetsAt }: Limit, now: number): string | null {
  if (resetsAt === null) return null;
  if (resetsAt <= now) return "Has reset since";
  if (resetsAt - now < DAY) return `Resets in ${duration(resetsAt - now)}`;
  return `Resets ${new Date(resetsAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
}

function AccountRow({ account }: { readonly account: Account }) {
  const now = useNow();
  const { name, plan, machines, checkedAt, limits, why, site } = account;
  const isOld = checkedAt !== null && now - checkedAt >= HOUR;
  return (
    <li className="fc-account">
      <Ring account={account} size={30} />
      <div className="fc-rows">
        <div className="fc-names">
          <b title={name}>{name}</b>
          <small>{[plan, machines.join(", "), isOld ? `checked ${duration(now - checkedAt)} ago` : null].filter(Boolean).join(" · ")}</small>
        </div>
        {limits.map((limit) => (
          <Gauge key={limit.id} name={limit.label} value={`${Math.round(limit.left)}% left`} share={limit.left} tone={toneOf(limit.left)}>
            <small>{resetOf(limit, now)}</small>
          </Gauge>
        ))}
        {why === null ? null : (
          <p className="fc-hint">
            {why}{" "}
            {site && /^https:\/\//i.test(site.url) ? (
              <a className="fc-focus" href={site.url} target="_blank" rel="noreferrer">
                {site.label}
              </a>
            ) : null}
          </p>
        )}
      </div>
    </li>
  );
}

export function UsageSheet() {
  const { api, actions } = useCanvas();
  const accounts = useAccounts();
  const offline = useBoard(({ model }) => [...model.machines.values()].filter(({ online }) => !online).map(({ name }) => name), sameList);
  const openPage = () => {
    actions.close();
    void api.router.navigate({ to: "/usage" });
  };
  return (
    <SheetFrame title="Usage" kind="quota">
      {accounts.length === 0 ? <p className="fc-hint">No machine has told anything about an account yet.</p> : null}
      {[...Map.groupBy(accounts, ({ provider }) => provider)].map(([provider, own]) => (
        <section key={provider}>
          <h3>{provider}</h3>
          <ul className="fc-rows">
            {own.map((account) => (
              <AccountRow key={account.key} account={account} />
            ))}
          </ul>
        </section>
      ))}
      <p className="fc-hint">
        As each machine last read it from the provider.{offline.length > 0 ? ` Not from ${offline.join(", ")}, offline now.` : ""}
      </p>
      <Act icon="chart" size={14} label="Open T3 Code’s usage page" className="fc-lined" onClick={openPage}>
        Activity and costs in T3 Code
      </Act>
    </SheetFrame>
  );
}
