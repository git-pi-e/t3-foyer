// Every provider account once, from all the machines that know it, with what is left of its limits. Pure.
import type { FleetLimits, FleetLimitWindow, FleetServer } from "../../../../host/fleetTypes";
import type { Tone } from "../tiles/pieces";

export interface Limit {
  readonly id: string;
  readonly label: string;
  /** From 0 to 100. */
  readonly left: number;
  readonly resetsAt: number | null;
}

export interface Account {
  readonly key: string;
  readonly driver: string;
  readonly provider: string;
  readonly name: string;
  readonly plan: string | undefined;
  readonly accent: string | undefined;
  readonly machines: ReadonlyArray<string>;
  readonly checkedAt: number | null;
  /** The one that ends the work first is in front: a weekly one, else one of a session, else any. */
  readonly limits: ReadonlyArray<Limit>;
  /** Why there is no limit to show, or null. */
  readonly why: string | null;
  readonly site: { readonly label: string; readonly url: string } | undefined;
}

/** One account as one machine knows it. */
interface Report {
  readonly machine: string;
  readonly instance: string;
  readonly driver: string;
  readonly provider: string;
  readonly email?: string | undefined;
  readonly workspaceId?: string | undefined;
  readonly plan?: string | undefined;
  readonly accent?: string | undefined;
  readonly usageLimits?: FleetLimits | undefined;
  readonly fault?: string | null;
}

export interface Source {
  readonly machine: string;
  readonly server: FleetServer;
}

const WEEK = 10_080;
const NAMES: Readonly<Record<string, string>> = { codex: "Codex", claudeAgent: "Claude", cursor: "Cursor", opencode: "OpenCode", copilot: "Copilot" };

/** Weekly ones first, then those of a session. */
function orderOf({ kind, label, windowDurationMins }: FleetLimitWindow): number {
  if (kind === "weekly" || windowDurationMins === WEEK || /week/i.test(label)) return 0;
  return kind === "session" || /session|\b(?:5|five)[ -]?h/i.test(label) ? 1 : 2;
}

const leftOf = ({ usedPercent }: FleetLimitWindow) => Math.min(100, Math.max(0, 100 - usedPercent));
const timeOf = (text = "") => Date.parse(text) || null;

const limitsOf = (windows: ReadonlyArray<FleetLimitWindow>): ReadonlyArray<Limit> =>
  windows
    .toSorted((a, b) => orderOf(a) - orderOf(b) || leftOf(a) - leftOf(b))
    .map((window) => ({ id: window.id, label: window.label, left: leftOf(window), resetsAt: timeOf(window.resetsAt) }));

export const toneOf = (left: number): Tone => (left <= 10 ? "bad" : left <= 25 ? "wait" : undefined);

function reportsOf({ machine, server: { providers, usageLimitSources = [] } }: Source): ReadonlyArray<Report> {
  const own = providers
    .filter(({ enabled, installed, usageLimits }) => enabled && (installed || usageLimits))
    .map(({ driver, instanceId, displayName, accentColor, auth, usageLimits }) => ({
      machine,
      instance: instanceId,
      driver,
      provider: NAMES[driver] ?? displayName ?? driver,
      email: auth.email,
      workspaceId: auth.workspaceId,
      plan: auth.label,
      accent: accentColor,
      usageLimits,
    }));
  const fromHubs = usageLimitSources.flatMap(({ id: hub, label, error, checkedAt, accounts, quotaAccounts = [] }): ReadonlyArray<Report> => {
    const fault = error ? `${label} did not answer: ${error}` : null;
    return [
      ...accounts.map((account) => ({ ...account, machine, instance: `${hub} ${account.id}`, provider: NAMES[account.driver] ?? account.driver, fault })),
      // The hub says which account it is, so the same one on two machines is the same here.
      ...quotaAccounts.map(({ id, label: email, windows }) => ({ machine, instance: id, driver: hub, provider: label, email, usageLimits: { checkedAt, windows }, fault })),
    ];
  });
  return [...own, ...fromHubs];
}

const isSame = (a: string | undefined, b: string | undefined) => a !== undefined && a.toLowerCase() === b?.toLowerCase();
const isSameLogin = (a: Report, b: Report) =>
  a.driver === b.driver && (isSame(a.email, b.email) || isSame(a.usageLimits?.credentialFingerprint, b.usageLimits?.credentialFingerprint));

/**
 * Puts together only what is surely the same account: the same provider and login, in the same workspace.
 * A machine that names no workspace joins the only one there is. One ring too many is better than a hidden one.
 */
function joined(reports: ReadonlyArray<Report>): ReadonlyArray<ReadonlyArray<Report>> {
  let groups: Array<ReadonlyArray<Report>> = [];
  for (const report of reports.toSorted((a, b) => Number(!a.workspaceId) - Number(!b.workspaceId))) {
    const known = groups.filter((group) => group.some((entry) => isSameLogin(entry, report)));
    const same = report.workspaceId ? known.filter((group) => group.some(({ workspaceId }) => workspaceId === report.workspaceId)) : known;
    const spaces = new Set(same.flat().map(({ workspaceId }) => workspaceId).filter(Boolean));
    if (same.length === 0 || spaces.size > 1) groups.push([report]);
    else groups = [...groups.filter((group) => !same.includes(group)), [...same.flat(), report]];
  }
  return groups;
}

const checked = ({ usageLimits }: Report) => timeOf(usageLimits?.checkedAt) ?? 0;
const windowsOf = ({ usageLimits }: Report) => usageLimits?.windows ?? [];

function whyEmpty({ usageLimits, fault }: Report): string {
  if (fault) return fault;
  if (!usageLimits) return "Not checked yet.";
  if (usageLimits.needsUsageAccess) return "T3 Code needs permission to read these limits.";
  if (usageLimits.externalUsage) return "Shown on another site.";
  const isFault = usageLimits.unavailable?.reason === "probeFailed";
  return usageLimits.unavailable?.message ?? (isFault ? "The last check failed." : "This kind of account has no limits.");
}

function accountOf(reports: ReadonlyArray<Report>): Account {
  // The newest reading wins, and any reading is better than none.
  const [best] = reports.toSorted((a, b) => Number(windowsOf(b).length > 0) - Number(windowsOf(a).length > 0) || checked(b) - checked(a)) as [Report];
  const pick = (field: "email" | "plan" | "accent") => best[field] ?? reports.find((report) => report[field])?.[field];
  const { driver, provider, machine, instance, usageLimits } = best;
  const limits = limitsOf(windowsOf(best));
  return {
    // Each report is in one account only, so its first one names it.
    key: `${driver} ${reports[0]!.machine} ${reports[0]!.instance}`,
    driver,
    provider,
    name: pick("email")?.toLowerCase() ?? (provider === instance ? machine : instance),
    plan: pick("plan"),
    accent: pick("accent"),
    machines: [...new Set(reports.map((report) => report.machine))],
    checkedAt: timeOf(usageLimits?.checkedAt),
    limits,
    why: limits.length > 0 ? null : whyEmpty(best),
    site: usageLimits?.externalUsage,
  };
}

/** The provider and the account nearest to a limit come first, and those without a reading last. */
export function readAccounts(sources: ReadonlyArray<Source>): ReadonlyArray<Account> {
  const nearest = ({ limits }: Account) => limits[0]?.left ?? 101;
  const accounts = joined(sources.flatMap(reportsOf)).map(accountOf).toSorted((a, b) => nearest(a) - nearest(b));
  return [...Map.groupBy(accounts, ({ provider }) => provider).values()].flat();
}
