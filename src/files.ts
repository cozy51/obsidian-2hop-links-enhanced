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

const icons: [RegExp, string][] = [
  [/^(md|txt|rtf)$/, "file-text"],
  [/^canvas$/, "layout-dashboard"],
  [/^pdf$/, "book-open"],
  [/^(xls.?|xlt.?|csv|tsv|ods|numbers)$/, "table"],
  [/^(doc.?|dot.?|odt|pages)$/, "file-type"],
  [/^(ppt.?|pps.?|pot.?|odp|key)$/, "presentation"],
  [/^(png|bmp|jpe?g|gif|webp|avif|svg|tiff?|heic)$/, "image"],
  [/^(mp4|webm|ogv|mov|mkv|avi|m4v|wmv)$/, "film"],
  [/^(mp3|wav|m4a|ogg|3gp|flac|aac|opus|wma)$/, "music"],
  [/^(zip|7z|rar|gz|tar)$/, "archive"],
];
export function fileIcon(file: TFile) {
  const ext = file.extension.toLowerCase();
  return icons.find(([pattern]) => pattern.test(ext))?.[1] ?? "file";
}
