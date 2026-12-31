// T3's terminal renderer, for the terminals on Fleet's canvas.
import type { FleetTerminal, TerminalColors, TerminalRenderer } from "./fleetTypes";

let readTheme: ((element: HTMLElement) => TerminalColors) | null = null;

export function fleetTerminal(): FleetTerminal | null {
  return {
    loadTerminal: async () => {
      const [surface, host, drawer] = await Promise.all([
        import("@t3tools/terminal-ghostty/surface"),
        import("~/terminal/ghostty/host"),
        import("~/components/ThreadTerminalDrawer"),
      ]);
      readTheme = drawer.terminalThemeFromApp;
      return { renderer: surface.GhosttyTerminalSurface satisfies TerminalRenderer, host: host.webGhosttyHost };
    },
    readTerminalTheme: (element) => readTheme?.(element) ?? null,
  };
}
