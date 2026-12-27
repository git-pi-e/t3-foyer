import { useEnvironmentThemeDefinitions } from "~/hooks/useEnvironmentTheme";
import { useTheme } from "~/hooks/useTheme";

import type { Themes } from "./types";

/** The themes in T3's themes folder, and which theme is in use. */
export function useThemes(): Themes {
  const { theme, setTheme } = useTheme();
  const published = useEnvironmentThemeDefinitions();
  return {
    active: theme,
    published: published.map(({ id, label }) => ({ id, label })),
    choose: (id) => setTheme(id),
  };
}
