import { Modal, TFile } from "obsidian";
import type Enhanced from "../main";
import type { Row } from "../links";
import type { VirtualLink } from "../virtual";
import { FilePicker } from "./FilePicker";

function append(parent: HTMLElement, tag: string, text = "", className = "") {
  const el = parent.ownerDocument.createElement(tag);
  el.textContent = text;
  el.className = className;
  parent.append(el);
  return el;
}
function button(parent: HTMLElement, text: string, action: () => void) {
  append(parent, "button", text).onclick = action;
}

/** Lists every directed link that makes up a result, with its origin. */
export class LinkTypes extends Modal {
  constructor(
    private plugin: Enhanced,
    private root: TFile,
    private row: Row,
  ) {
    super(plugin.app);
  }
  onOpen() {
    const { t, links, settings } = this.plugin;
    this.setTitle(t("linkType"));
    this.contentEl.classList.add("thex-links-modal");
    const seen = new Set<string>();
    const show = (source: string, target: string) => {
      const key = source + "\0" + target;
      const { normal, virtual } = links.origin(source, target, settings);
      if (seen.has(key) || (!normal && !virtual)) return;
      seen.add(key);
      const item = append(this.contentEl, "div", "", "thex-links-item");
      append(item, "div", source + " → " + target);
      if (normal) append(item, "small", t("normalLink"));
      if (virtual) {
        const link = links.virtual.get(source, target)!;
        append(
          item,
          "small",
          t("virtualLink") +
            "（" +
            t("created") +
            ": " +
            new Date(link.created).toLocaleString(settings.language) +
            "）",
        );
      }
    };
    const pairs = [[this.root.path, this.row.file.path], ...this.row.routes];
    for (const path of pairs)
      for (let i = 1; i < path.length; i++) {
        show(path[i - 1], path[i]);
        show(path[i], path[i - 1]);
      }
  }
  onClose() {
    this.contentEl.replaceChildren();
  }
}

export class BrokenLinks extends Modal {
  constructor(private plugin: Enhanced) {
    super(plugin.app);
  }
  onOpen() {
    this.setTitle(this.plugin.t("brokenManage"));
    this.contentEl.classList.add("thex-links-modal");
    this.draw();
  }
  onClose() {
    this.contentEl.replaceChildren();
  }
  private remove(links: VirtualLink[]) {
    if (
      !window.confirm(
        this.plugin.t("confirmRemove") + " (" + links.length + ")",
      )
    )
      return;
    this.plugin.removeVirtual(links);
    this.draw();
  }
  private draw() {
    const p = this.plugin,
      t = p.t,
      el = this.contentEl;
    el.replaceChildren();
    const broken = p.brokenLinks();
    if (!broken.length) {
      append(el, "p", t("brokenNone"));
      return;
    }
    append(el, "p", t("brokenHint"));
    const groups = new Map<string, VirtualLink[]>();
    for (const link of broken)
      for (const path of [link.source, link.target])
        if (!p.exists(path))
          groups.set(path, [...(groups.get(path) ?? []), link]);
    for (const [path, links] of groups) {
      const group = append(el, "section");
      const head = append(group, "div", "", "thex-links-head");
      append(head, "strong", path + " (" + links.length + ")");
      button(head, t("relink"), () =>
        p.show(
          new FilePicker(p, {
            title: t("relink") + ": " + path,
            query: path
              .split("/")
              .pop()!
              .replace(/\.[^.]+$/, ""),
            onChoose: ([file]) => {
              p.relink(path, file);
              this.draw();
            },
          }),
        ),
      );
      button(head, t("remove"), () => this.remove(links));
      for (const link of links) {
        const item = append(
          group,
          "div",
          "",
          "thex-links-item thex-links-head",
        );
        append(item, "span", link.source + " → " + link.target);
        if (links.length > 1)
          button(item, t("remove"), () => this.remove([link]));
      }
    }
    button(el, t("removeAll"), () => this.remove(broken));
  }
}
