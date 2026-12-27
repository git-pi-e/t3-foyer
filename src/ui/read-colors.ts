// Turns CSS colours into numbers, as the browser would paint them.
import { BLACK, mix, WHITE, type Rgb } from "../core/readable";

/** Gives the solid colour that a CSS colour makes on top of another one. */
export type ReadColor = (source: string, under: Rgb) => Rgb;

/** Runs `use` with a reader and the colour behind the whole page. Returns null if the browser has no canvas. */
export function withColors<T>(use: (read: ReadColor, behind: Rgb) => T): T | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const over = (color: string, under: Rgb): Rgb => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0, alpha = 255] = context.getImageData(0, 0, 1, 1).data;
    return mix(under, [red, green, blue], alpha / 255);
  };
  const probe = document.createElement("span");
  probe.hidden = true;
  document.body.append(probe);
  const read: ReadColor = (source, under) => {
    // Important, because a theme's own CSS may recolour every element.
    probe.style.setProperty("color", source, "important");
    return over(getComputedStyle(probe).color, under);
  };
  // A theme with a picture makes its page colour see-through, so what counts is painted further back.
  const root = document.documentElement;
  const behind = [root, document.body].reduce<Rgb>(
    (under, element) => over(getComputedStyle(element).backgroundColor, under),
    root.classList.contains("dark") ? BLACK : WHITE,
  );
  try {
    return use(read, behind);
  } finally {
    probe.remove();
  }
}
