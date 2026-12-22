import type { TFile } from "obsidian";

/** Notes keep their plain name; other files need the extension to be told
 * apart (report.pdf / report.xlsx). */
export function displayName(file: TFile) {
  return !file.extension || /^(md|canvas)$/i.test(file.extension)
    ? file.basename
    : file.basename + "." + file.extension;
}
export const isImage = (file: TFile) =>
  /^(png|bmp|jpg|jpeg|gif|webp|avif)$/i.test(file.extension);
