import { useState } from "react";

import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { joinPath, slug, webLink, when } from "../../core/format";
import { inbox, type ProjectActivity } from "../../core/model";
import { useToolCalls } from "../../host/activity";
import { useArtifacts } from "../../host/artifacts";
import { useFile, useFolder, useLocalEnvironment } from "../../host/files";
import { Markdown } from "../../host/markdown";
import { useNavigation } from "../../host/navigation";
import type { FoyerArtifact, FoyerEntry, FoyerThreadRef } from "../../host/types";
import { Button, Dialog, Empty, Icon, IconButton, useNow } from "../../ui/kit";
import { Earlier } from "../activity/views";
import { dismissAsk, useAsks } from "../review/asks";

/** Everything waiting for an answer, across all projects. */
export function DecisionRows({ onOpen }: { readonly onOpen?: () => void }) {
  const { home } = useConfig();
  const { threads, projectOf } = useWorkspace();
  const navigation = useNavigation();
  const now = useNow();
  const written = useAsks(threads);
  const asks = inbox(threads, home.days, now, written).filter(({ severity }) => severity === "ask");
  if (asks.length === 0) return <Empty>No approvals, questions or plans are waiting.</Empty>;
  return (
    <ul className="fy-rows">
      {asks.map(({ thread, tag, detail, action, written: guessed }) => (
        <li key={thread.key}>
          <div className="fy-row-text">
            <strong>{thread.title}</strong>
            <span>
              <em className="fy-tag" data-severity="good">
                {tag}
              </em>
              {detail} · {projectOf(thread)?.title ?? "No project"}
            </span>
          </div>
          <Button
            onClick={() => {
              onOpen?.();
              navigation.openThread(thread.environmentId, thread.id);
            }}
          >
            {action}
          </Button>
          {guessed ? <IconButton label="Not a question for me" icon="close" onClick={() => dismissAsk(thread)} /> : null}
        </li>
      ))}
    </ul>
  );
}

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
  const file = useFile(environmentId, root, path);
  const folder = joinPath(root, path.split("/").slice(0, -1).join("/"));
  return (
    <Dialog title={path.split("/").at(-1) ?? path} onClose={onClose} wide>
      <p className="fy-faint">{joinPath(root, path)}</p>
      {file.error ? (
        <Empty>{file.error}</Empty>
      ) : !file.data ? (
        <Empty>Loading…</Empty>
      ) : !file.data.exists ? (
        <Empty>This file no longer exists.</Empty>
      ) : /\.(md|mdx|markdown)$/i.test(path) ? (
        <Markdown text={file.data.text} cwd={folder} />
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

const DOCUMENTS = /^(readme|agents|claude|contributing|architecture|roadmap|todo|status|plan|changelog)\b.*\.(md|mdx|txt)$/i;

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
  const vault = config.vault.path;
  const notesFolder = joinPath("", config.vault.projectsFolder, slug(project.title)).replace(/^\//, "");
  const notes = useFolder(vault === "" ? null : local, vault, vault === "" ? null : notesFolder);
  const guides = (files.data ?? []).filter(({ folder, name }) => !folder && DOCUMENTS.test(name));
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
        <Documents
          entries={guides}
          onOpen={(path) => setPreview({ root: member.root, environment: member.environmentId, path })}
        />
        {local ? (
          <Documents
            entries={vaultNotes}
            onOpen={(path) => setPreview({ root: vault, environment: local, path })}
          />
        ) : null}
      </ul>
      {files.error ? <Empty>{files.error}</Empty> : null}
      {files.data && links.length + guides.length + vaultNotes.length === 0 ? (
        <Empty>No guides found. Add a README, an AGENTS.md or a link.</Empty>
      ) : null}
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
