import { useTheme } from "~/hooks/useTheme";

export function useAppearance() {
  const { resolvedTheme, setAppearanceMode } = useTheme();
  return {
    appearance: resolvedTheme,
    setAppearance: (next: "light" | "dark") => {
      setAppearanceMode(next);
    },
  };
}
