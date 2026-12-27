import type { Themes } from "../types";

export function useThemes(): Themes {
  return { active: "", published: [], choose: () => false };
}
