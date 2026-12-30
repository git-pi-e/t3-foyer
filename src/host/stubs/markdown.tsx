import type { MarkdownComponent } from "../types";

export const Markdown: MarkdownComponent = ({ text }) => <pre className="foyer-plain">{text}</pre>;
