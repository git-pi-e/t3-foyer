// Makes a picture small enough to be saved with a note.

export const PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MOST_BYTES = 25 * 1024 * 1024;
/** The longest side that is kept, in pixels. */
const LONGEST = 1_400;
const QUALITY = 0.82;

/** Only what this file made is ever shown. Anything else in a note stays there unseen. */
export const isPhoto = (address: string) => address.startsWith("data:image/webp;base64,");

/** Rejects with a text for the person. */
export async function toPhoto(file: File): Promise<string> {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error("A note takes PNG, JPEG and WebP pictures.");
  if (file.size > MOST_BYTES) throw new Error("This picture is over 25 MB.");
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw new Error("This picture could not be read.");
  const share = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * share));
  canvas.height = Math.max(1, Math.round(picture.height * share));
  canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const address = canvas.toDataURL("image/webp", QUALITY);
  if (!isPhoto(address)) throw new Error("This browser cannot store pictures as WebP.");
  return address;
}
