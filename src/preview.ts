import type { App, TFile } from "obsidian";
import { isImage } from "./files";
export async function readPreview(app: App, file: TFile, length: number) {
  if (file.stat.size > 1000000 || file.extension !== "md") return "";
  const content = await app.vault.cachedRead(file);
  const updatedContent = content.replace(
    /^---\r?\n[\s\S]*?\n---(?:\r?\n|$)/,
    "",
  );
  return Array.from(
    shortenExternalLinkInPreview(updatedContent.slice(0, 12000))
      .split(/\n/)
      .filter((line) => line.trim() && !/^#|^https?:\/\//.test(line))
      .join(" ")
      .trim(),
  )
    .slice(0, length)
    .join("");
}
export function thumbnail(app: App, file: TFile) {
  if (isImage(file)) return app.vault.getResourcePath(file);
  for (const embed of app.metadataCache.getFileCache(file)?.embeds ?? []) {
    if (/^[a-z]+:|^\/\//i.test(embed.link)) continue;
    const image = app.metadataCache.getFirstLinkpathDest(embed.link, file.path);
    if (image && isImage(image)) return app.vault.getResourcePath(image);
  }
}
export function shortenExternalLinkInPreview(content: string): string {
  const regex = /\[([^\]]+)\]\(([^)]+)\)/g;
  return content.replace(regex, "[$1](...)");
}
