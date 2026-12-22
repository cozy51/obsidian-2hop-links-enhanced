import { Modal, TFile } from "obsidian";
import type Enhanced from "../main";
import type { Row } from "../links";

/** Lists every directed link that makes up a result, with its type. */
export class LinkTypes extends Modal {
  constructor(
    private plugin: Enhanced,
    private root: TFile,
    private row: Row,
  ) {
    super(plugin.app);
  }
  onOpen() {
    const { t, links, settings } = this.plugin,
      doc = this.contentEl.ownerDocument;
    this.setTitle(t("linkType"));
    this.contentEl.classList.add("thex-links-modal");
    const seen = new Set<string>();
    const show = (source: string, target: string) => {
      const text = source + " → " + target;
      if (seen.has(text) || !links.forward.get(source)?.has(target)) return;
      seen.add(text);
      const item = doc.createElement("div"),
        type = doc.createElement("small");
      item.className = "thex-links-item";
      type.textContent = t(
        settings.virtual && links.isVirtual(source, target)
          ? "virtualLink"
          : "normalLink",
      );
      item.append(text, type);
      this.contentEl.append(item);
    };
    const paths = [[this.root.path, this.row.file.path], ...this.row.routes];
    for (const path of paths)
      for (let i = 1; i < path.length; i++) {
        show(path[i - 1], path[i]);
        show(path[i], path[i - 1]);
      }
  }
  onClose() {
    this.contentEl.replaceChildren();
  }
}
