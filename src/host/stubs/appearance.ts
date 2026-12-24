export function useAppearance() {
  const dark = document.documentElement.classList.contains("dark");
  return { appearance: dark ? ("dark" as const) : ("light" as const), setAppearance: () => {} };
}
