import { lazy, Suspense } from "react";

const ChatMarkdown = lazy(() => import("~/components/ChatMarkdown"));

export function Markdown({ text, cwd }: { readonly text: string; readonly cwd: string }) {
  return (
    <Suspense fallback={<pre className="foyer-plain">{text}</pre>}>
      <ChatMarkdown text={text} cwd={cwd} />
    </Suspense>
  );
}
