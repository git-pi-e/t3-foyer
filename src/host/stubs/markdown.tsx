export function Markdown({ text }: { readonly text: string; readonly cwd: string }) {
  return <pre className="foyer-plain">{text}</pre>;
}
