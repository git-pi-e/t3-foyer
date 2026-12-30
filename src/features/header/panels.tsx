import { useCallback, useEffect, useRef, useState } from "react";

import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { joinPath, slug, webLink, when } from "../../core/format";
import { GUIDE_SEARCHES, guidesIn, leftOut, type GuideGroup } from "../../core/guides";
import type { ProjectActivity } from "../../core/model";
import { useToolCalls } from "../../host/activity";
import { useArtifacts } from "../../host/artifacts";
import { useFile, useFileSearch, useFolder, useLocalEnvironment } from "../../host/files";
import { Markdown } from "../../host/markdown";
import { useNavigation } from "../../host/navigation";
import type { FoyerArtifact, FoyerEntry, FoyerThreadRef } from "../../host/types";
import { Button, Dialog, Empty, Icon, useNow } from "../../ui/kit";
import { Earlier } from "../activity/views";

const DOCUMENT = /\.(md|mdx|markdown)$/i;

export function FilePreview({
  environmentId,
  root,
  path,
  onClose,
}: {
  readonly environmentId: string | null;
  readonly root: string;
  readonly path: string;
  readonly onClose: () => void;
}) {
  // A link in a document leads to the next one, and Back returns the way it came.
  const [trail, setTrail] = useState<ReadonlyArray<string>>([]);
  const shown = trail.at(-1) ?? path;
  const file = useFile(environmentId, root, shown);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The dialog scrolls, and the next document starts at its top.
    top.current?.closest(".fy-dialog-body")?.scrollTo(0, 0);
  }, [shown]);
  return (
    <Dialog title={shown.split("/").at(-1) ?? shown} onClose={onClose} wide>
      <div ref={top} className="fy-document-top">
        {trail.length > 0 ? (
          <Button look="quiet" icon="left" onClick={() => setTrail(trail.slice(0, -1))}>
            Back
          </Button>
        ) : null}
        <p className="fy-faint">{joinPath(root, shown)}</p>
      </div>
      {file.error ? (
        <Empty>{file.error}</Empty>
      ) : !file.data ? (
        <Empty>Loading…</Empty>
      ) : !file.data.exists ? (
        <Empty>This file no longer exists.</Empty>
      ) : DOCUMENT.test(shown) ? (
        <Markdown
          text={file.data.text}
          environmentId={environmentId}
          root={root}
          path={shown}
          onOpen={(next) => {
            // Other files open the way T3 opens them, since only text can be shown here.
            if (!DOCUMENT.test(next)) return false;
            // A link to a heading of this same file is no step that Back could undo.
            if (next !== shown) setTrail([...trail, next]);
            return true;
          }}
        />
      ) : (
        <pre className="foyer-plain">{file.data.text}</pre>
      )}
      {file.data?.truncated ? <Empty>This is only the first part of a long file.</Empty> : null}
    </Dialog>
  );
}

const ARTIFACT_ICON: Record<FoyerArtifact["kind"], string> = {
  file: "page",
  plan: "plan",
  page: "page",
  pull: "pull",
  issue: "issue",
};

/** What a thread made to be looked at: HTML pages, plans, pull requests and issues. */
export function useThreadArtifacts(thread: FoyerThreadRef | null): ReadonlyArray<FoyerArtifact> {
  const made = useArtifacts(thread);
  const { threads } = useWorkspace();
  const own = thread
    ? threads.filter(({ environmentId, id }) => environmentId === thread.environmentId && id === thread.id)
    : [...threads].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 60);
  const links = own.flatMap(({ title, links: found }) =>
    found.map(({ kind, label, url }) => ({
      key: url,
      kind,
      label,
      detail: title,
      at: 0,
      url,
      path: "",
      source: null,
    })),
  );
  return [...made, ...links];
}

export function ArtifactRows({
  artifacts,
  onOpen,
}: {
  readonly artifacts: ReadonlyArray<FoyerArtifact>;
  readonly onOpen: (artifact: FoyerArtifact) => void;
}) {
  const now = useNow();
  if (artifacts.length === 0) {
    return <Empty>HTML pages, plans, pull requests and issues of this thread show up here.</Empty>;
  }
  return (
    <ul className="fy-files">
      {artifacts.slice(0, 60).map((artifact) => {
        const { key, kind, label, detail, at, url } = artifact;
        const content = (
          <>
            <Icon name={ARTIFACT_ICON[kind]} size={15} />
            <span className="fy-row-text">
              <strong>{label}</strong>
              <span>
                {detail}
                {at > 0 ? ` · ${when(at, now)}` : ""}
              </span>
            </span>
          </>
        );
        return (
          <li key={key}>
            {url ? (
              <a href={url} target="_blank" rel="noreferrer">
                {content}
              </a>
            ) : kind === "plan" ? (
              <div>{content}</div>
            ) : (
              <button type="button" onClick={() => onOpen(artifact)}>
                {content}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Pages from turns that T3 has not sent yet would otherwise be missing without a word. */
export function EarlierArtifacts({ thread }: { readonly thread: FoyerThreadRef }) {
  const { folded, more } = useToolCalls(thread);
  return (
    <div className="fy-popover-end">
      <Earlier thread={thread} folded={folded} more={more} empty={false} />
    </div>
  );
}

type Found = ReadonlyMap<string, { readonly paths: ReadonlyArray<string>; readonly cut: boolean }>;

function Search({
  environmentId,
  root,
  query,
  onFound,
}: {
  readonly environmentId: string;
  readonly root: string;
  readonly query: string;
  readonly onFound: (query: string, paths: ReadonlyArray<string>, cut: boolean) => void;
}) {
  const { data, error, cut } = useFileSearch(environmentId, root, query);
  useEffect(() => {
    if (data !== null) onFound(query, data, cut && leftOut(data));
    else if (error !== null) onFound(query, [], false);
    // The list is a new one each time, so its text says whether it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.join("\n"), error, cut, query, onFound]);
  return null;
}

/** The files right inside one folder of the project. */
function Top({ environmentId, root, folder, onFound }: Omit<Parameters<typeof Search>[0], "query"> & { readonly folder: string }) {
  const { data, error } = useFolder(environmentId, root, folder);
  const paths = data?.filter((entry) => !entry.folder).map(({ path }) => path) ?? [];
  const done = data !== null || error !== null;
  useEffect(() => {
    if (done) onFound(`${folder}/`, paths, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, paths.join("\n"), folder, onFound]);
  return null;
}

/** Folders looked into one by one when a search leaves files out. */
const MOST_FOLDERS = 150;
const MOST_OPEN = 4;

function Guides({ group, open, onOpen }: { readonly group: GuideGroup; readonly open: boolean; readonly onOpen: (path: string) => void }) {
  const rows = (
    <ul className="fy-files">
      {group.paths.map((path) => (
        <li key={path}>
          <button type="button" title={path} onClick={() => onOpen(path)}>
            <Icon name="file" size={15} />
            <span>{group.folder === "" ? path : path.slice(group.folder.length + 1)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  return group.folder === "" ? (
    rows
  ) : (
    <details className="fy-guides" open={open}>
      <summary>
        {group.folder} <small>{group.paths.length}</small>
      </summary>
      {rows}
    </details>
  );
}

function Documents({
  entries,
  onOpen,
}: {
  readonly entries: ReadonlyArray<FoyerEntry>;
  readonly onOpen: (path: string) => void;
}) {
  return entries.map(({ path, name }) => (
    <li key={path}>
      <button type="button" onClick={() => onOpen(path)}>
        <Icon name="file" size={15} />
        <span>{name}</span>
      </button>
    </li>
  ));
}

/** A project's links, guides and vault notes. */
export function ProjectContext({ entry }: { readonly entry: ProjectActivity }) {
  const config = useConfig();
  const navigation = useNavigation();
  const local = useLocalEnvironment();
  const [preview, setPreview] = useState<{ root: string; environment: string; path: string } | null>(
    null,
  );
  const { project } = entry;
  const member = project.members.find(({ environmentId }) => environmentId === local) ?? project.members[0]!;
  const files = useFolder(member.environmentId, member.root, "");
  const [found, setFound] = useState<Found>(new Map());
  const [query, setQuery] = useState("");
  const onFound = useCallback(
    (search: string, paths: ReadonlyArray<string>, cut: boolean) => setFound((before) => new Map(before).set(search, { paths, cut })),
    [],
  );
  const vault = config.vault.path;
  const notesFolder = joinPath("", config.vault.projectsFolder, slug(project.title)).replace(/^\//, "");
  const notes = useFolder(vault === "" ? null : local, vault, vault === "" ? null : notesFolder);
  const top = (files.data ?? []).filter(({ folder }) => !folder).map(({ path }) => path);
  const everything = guidesIn([...top, ...[...found.values()].flatMap(({ paths }) => paths)]);
  const wanted = query.trim().toLowerCase();
  const guides = everything.flatMap(({ folder, paths }) => {
    const kept = paths.filter((path) => path.toLowerCase().includes(wanted));
    return kept.length > 0 ? [{ folder, paths: kept }] : [];
  });
  const count = everything.reduce((sum, { paths }) => sum + paths.length, 0);
  const cut = [...found.values()].some((search) => search.cut);
  // With more files than T3 gives for one search, a repository must at least not lose the guides at its top.
  const folders = cut
    ? (files.data ?? []).filter(({ folder, name }) => folder && !name.startsWith(".")).slice(0, MOST_FOLDERS)
    : [];
  const searching =
    (files.data === null && files.error === null) ||
    GUIDE_SEARCHES.some((search) => !found.has(search)) || folders.some(({ path }) => !found.has(`${path}/`));
  const vaultNotes = (notes.data ?? []).filter(({ folder, name }) => !folder && /\.(md|txt)$/i.test(name));
  const links = [config.projects[project.key]?.link ?? "", project.webUrl].filter(
    (link, index, list) => link !== "" && list.indexOf(link) === index,
  );
  return (
    <>
      <ul className="fy-files">
        {links.map((link) => (
          <li key={link}>
            <a href={webLink(link)} target="_blank" rel="noreferrer">
              <Icon name="globe" size={15} />
              <span>{link.replace(/^https?:\/\//, "")}</span>
              <Icon name="out" size={14} />
            </a>
          </li>
        ))}
      </ul>
      {GUIDE_SEARCHES.map((search) => (
        <Search key={search} environmentId={member.environmentId} root={member.root} query={search} onFound={onFound} />
      ))}
      {folders.map(({ path }) => (
        <Top key={path} environmentId={member.environmentId} root={member.root} folder={path} onFound={onFound} />
      ))}
      {count > 12 ? (
        <input
          type="search"
          className="fy-panel-search"
          aria-label="Search guides"
          placeholder={`Search ${count} guides`}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      ) : null}
      {guides.map((group) => (
        <Guides
          key={`${group.folder}\n${wanted === ""}`}
          group={group}
          open={wanted !== "" || everything.length <= MOST_OPEN}
          onOpen={(path) => setPreview({ root: member.root, environment: member.environmentId, path })}
        />
      ))}
      {local && vaultNotes.length > 0 ? (
        <details className="fy-guides" open>
          <summary>
            Your notes <small>{vaultNotes.length}</small>
          </summary>
          <ul className="fy-files">
            <Documents entries={vaultNotes} onOpen={(path) => setPreview({ root: vault, environment: local, path })} />
          </ul>
        </details>
      ) : null}
      {files.error ? <Empty>{files.error}</Empty> : null}
      {searching && !files.error ? <Empty>Looking for guides…</Empty> : null}
      {!searching && files.data && links.length + count + vaultNotes.length === 0 ? (
        <Empty>No README, AGENTS.md, CLAUDE.md or GEMINI.md anywhere in {project.title}.</Empty>
      ) : null}
      {count > 0 && guides.length === 0 ? <Empty>No guide has this in its path.</Empty> : null}
      {cut ? <p className="fy-faint">There are more guides than T3 lists. Each folder’s own are here, and some deeper ones are missing.</p> : null}
      {config.features.vaultPage && vault !== "" ? (
        <button
          type="button"
          className="fy-more"
          onClick={() => navigation.openView({ page: "vault", folder: "" })}
        >
          Find documents
        </button>
      ) : null}
      {preview ? (
        <FilePreview
          environmentId={preview.environment}
          root={preview.root}
          path={preview.path}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </>
  );
}
