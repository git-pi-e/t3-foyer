import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type MouseEvent } from "react";

import { T3_LAYER_INSIDE } from "../kernel/escape";
import type { MarkdownComponent } from "./types";

type Props = ComponentProps<MarkdownComponent>;

// Together these are T3's own view of a Markdown file. They load with the first document, because the parser is large.
const load = async () => {
  const [chat, pieces, preview, pictures, layers, runner, assets, session, urls, settings] = await Promise.all([
    import("~/components/ChatMarkdown"),
    import("~/components/files/markdownPieces"),
    import("~/components/files/FileMarkdownPreview"),
    import("~/components/chat/hostImageUrl"),
    import("~/components/ui/portal-container"),
    import("~/state/use-atom-query-runner"),
    import("~/state/assets"),
    import("~/state/session"),
    import("~/assets/assetUrls"),
    import("~/hooks/useSettings"),
  ]);
  return {
    ChatMarkdown: chat.default,
    markdownPieces: pieces.markdownPieces,
    fileMarkdownBaseDir: preview.fileMarkdownBaseDir,
    HostImageUrlContext: pictures.HostImageUrlContext,
    PortalContainerContext: layers.PortalContainerContext,
    useAtomQueryRunner: runner.useAtomQueryRunner,
    assetEnvironment: assets.assetEnvironment,
    readPreparedConnection: session.readPreparedConnection,
    resolveAssetUrl: urls.resolveAssetUrl,
    useClientSettings: settings.useClientSettings,
  };
};

let parts: Awaited<ReturnType<typeof load>>;

/** Shown until the address of a picture is known. It has no size, so nothing flashes in its place. */
const WAITING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** No picture at all, so T3 says in words that it is missing. */
const MISSING = "data:,";

/** The path of a link, without the line it points to. T3 has taken the heading off already, and a name can hold a question mark. */
const fileOf = (href: string) => href.replace(/(?::\d+){1,2}$/, "");

function Rendered({ text, environmentId, root, path, onOpen }: Props) {
  const { ChatMarkdown, HostImageUrlContext, PortalContainerContext } = parts;
  type Environment = NonNullable<ComponentProps<typeof ChatMarkdown>["environmentId"]>;
  const environment = (environmentId ?? undefined) as Environment | undefined;
  const math = parts.useClientSettings((settings) => settings.mathRenderingEnabled);
  // The file is parsed once, as T3's file view does, so headings, footnotes and raw HTML work across its pieces.
  const pieces = useMemo(() => parts.markdownPieces(text, math), [text, math]);
  const createUrl = parts.useAtomQueryRunner(parts.assetEnvironment.createUrl, { reportFailure: false, refresh: true });
  const [pictures, setPictures] = useState<ReadonlyMap<string, string | null>>(() => new Map());
  const asked = useRef(new Set<string>());
  // T3 opens its menus, tips and enlarged pictures in the page, which lies under a dialog that is open.
  const [layer, setLayer] = useState<HTMLElement | undefined>(undefined);
  const attach = useCallback((node: HTMLDivElement | null) => {
    if (node) setLayer(node.closest("dialog") ?? undefined);
  }, []);
  useEffect(() => {
    if (!layer) return;
    // Escape closes what is in front. The browser would close the dialog around it in the same press.
    let isTaken = false;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !document.querySelector(T3_LAYER_INSIDE)) return;
      isTaken = true;
      // The browser asks the dialog right after the key. The next press is a new question.
      setTimeout(() => {
        isTaken = false;
      });
    };
    const onCancel = (event: Event) => {
      if (!isTaken) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    layer.addEventListener("cancel", onCancel, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      layer.removeEventListener("cancel", onCancel, true);
    };
  }, [layer]);

  // T3 asks a thread for its pictures. A guide can be open without one, so the folder is asked instead.
  const pictureAt = (file: string): string => {
    const known = pictures.get(file);
    if (known !== undefined) return known ?? MISSING;
    if (!environment) return MISSING;
    if (!asked.current.has(file)) {
      asked.current.add(file);
      const keep = (url: string | null) => setPictures((before) => new Map(before).set(file, url));
      void createUrl({ environmentId: environment, input: { resource: { _tag: "draft-workspace-file", cwd: root, path: file } } }).then(
        (result) => {
          const base = parts.readPreparedConnection(environment)?.httpBaseUrl;
          keep(result._tag === "Success" && base ? parts.resolveAssetUrl(base, result.value.relativeUrl) : null);
        },
        () => keep(null),
      );
    }
    return WAITING;
  };

  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = (event.target as Element).closest?.("a[href]")?.getAttribute("href") ?? "";
    const taken = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (href.startsWith("#")) {
      // T3 looks for a heading in the whole window, and the chat behind this can have one of the same name.
      const id = CSS.escape(decodeURIComponent(href.slice(1)));
      const heading = id === "" ? null : event.currentTarget.querySelector(`[id="${id}"], [id="user-content-${id}"], a[name="${id}"]`);
      if (!heading) return;
      heading.scrollIntoView({ block: "start" });
      taken();
      return;
    }
    // T3 writes a link to a file as its whole path. Anything else is a web address.
    const folder = `${root.replace(/\/+$/, "")}/`;
    if (!onOpen || !href.startsWith(folder)) return;
    if (onOpen(fileOf(href).slice(folder.length))) taken();
  };

  return (
    <div ref={attach} className="foyer-document" onClickCapture={onClickCapture}>
      <PortalContainerContext value={layer}>
        <HostImageUrlContext value={pictureAt}>
          {pieces.map((piece, index) =>
            piece.plainText === undefined ? (
              <ChatMarkdown
                key={index}
                text={piece.source}
                tree={piece.tree}
                cwd={root}
                imageBaseDir={parts.fileMarkdownBaseDir(root, path)}
                environmentId={environment}
              />
            ) : (
              <pre key={index} className="foyer-plain">
                {piece.plainText}
              </pre>
            ),
          )}
        </HostImageUrlContext>
      </PortalContainerContext>
    </div>
  );
}

const Loaded = lazy(async () => {
  parts = await load();
  return { default: Rendered };
});

/** A Markdown file as T3's own file view draws it, with its pictures, raw HTML, tables and links. */
export const Markdown: MarkdownComponent = (props) => (
  <Suspense fallback={<pre className="foyer-plain">{props.text}</pre>}>
    {/* Another file starts without the pictures of the last one. */}
    <Loaded key={`${props.environmentId}\n${props.root}\n${props.path}`} {...props} />
  </Suspense>
);
