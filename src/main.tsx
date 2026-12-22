import { Plugin, MarkdownView, TFile, Notice, WorkspaceLeaf } from "obsidian";
import React from "react";
import ReactDOM from "react-dom";
import { Links } from "./links";
import { TwohopSettingTab } from "./settings/TwohopSettingTab";
import { restore, saveSettings, Key } from "./settings";
import { translator } from "./i18n";
import { VIEW, SeparatePaneView } from "./ui/SeparatePaneView";
import Root from "./ui/TwohopLinksRootView";

const FOOTER_TARGET = "thex-has-footer";

export default class Enhanced extends Plugin {
  settings = restore(null);
  links = new Links();
  source: WorkspaceLeaf | null = null;
  file: TFile | null = null;
  private host: HTMLElement | null = null;
  private timer: number;
  private lastScheduled = 0;
  private enabled = true;
  private ready = false;
  private pending = Promise.resolve();
  private revision = 0;
  private generation = 0;
  private placement = 0;
  private canvasVersion = new WeakMap<TFile, number>();
  get t() {
    return translator(this.settings.language);
  }
  error = () => {
    new Notice(this.t("error"));
  };
  changed(key: Key) {
    this.pending = this.pending
      .then(() => saveSettings(this))
      .catch(this.error);
    if (key === "language") this.commands(true);
    if (!this.ready) return;
    if (key === "keys" || key === "property") this.rebuild();
    if (key === "position") this.place(true).catch(this.error);
    else this.schedule();
  }
  private commands(replace = false) {
    for (const id of ["refresh", "toggle"]) {
      if (replace) this.removeCommand(id);
      this.addCommand({
        id,
        name: this.t(id),
        callback: () => {
          this.enabled = id === "refresh" || !this.enabled;
          this.place(!this.enabled).catch(this.error);
        },
      });
    }
  }
  async onload() {
    this.settings = restore(await this.loadData());
    this.registerHoverLinkSource(VIEW, {
      display: "2Hop Links Enhanced",
      defaultMod: false,
    });
    this.registerView(VIEW, (leaf) => new SeparatePaneView(leaf));
    this.addSettingTab(new TwohopSettingTab(this));
    this.commands();
    const { workspace: w, vault, metadataCache: m } = this.app;
    w.onLayoutReady(() => {
      this.ready = true;
      this.rebuild();
      this.select(w.getActiveFile());
      this.place(false).catch(this.error);
      this.registerEvent(w.on("file-open", (f) => this.select(f)));
      this.registerEvent(
        w.on("active-leaf-change", (leaf) => {
          if (leaf?.view instanceof MarkdownView) this.select(leaf.view.file);
        }),
      );
      this.registerEvent(w.on("layout-change", () => this.schedule()));
      this.registerEvent(m.on("resolve", (file) => this.index(file)));
      this.registerEvent(m.on("changed", (file) => this.index(file)));
      this.registerEvent(
        vault.on("modify", (file) => {
          if (file instanceof TFile && file.extension === "canvas")
            this.index(file);
        }),
      );
      this.registerEvent(
        vault.on("create", (file) => {
          if (file instanceof TFile) this.index(file);
        }),
      );
      this.registerEvent(
        vault.on("delete", (file) => {
          this.links.remove(file.path);
          if (file === this.file) {
            this.file = null;
            this.clear();
          }
          this.schedule();
        }),
      );
      this.registerEvent(
        vault.on("rename", (file, old) => {
          if (file instanceof TFile) {
            this.links.remove(old);
            this.index(file);
            const hidden = this.settings.hidden.split("\n");
            if (hidden.includes(old)) {
              this.settings.hidden = hidden
                .map((v) => (v === old ? file.path : v))
                .join("\n");
              this.changed("hidden");
            }
          } else this.rebuild();
          this.schedule();
        }),
      );
    });
  }
  private select(file: TFile | null) {
    if (!this.ready) return;
    if (!file && !this.inline) return;
    if (file && !["md", "canvas"].includes(file.extension)) file = null;
    if (file !== this.file) this.clear();
    this.file = file;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view) this.source = view.leaf;
    this.schedule();
  }
  private get inline() {
    return ["top", "bottom"].includes(this.settings.position);
  }
  private index(file: TFile) {
    const { metadataCache: m, vault } = this.app;
    if (!["md", "canvas"].includes(file.extension)) return;
    this.links.update(file, m.getFileCache(file), this.settings);
    if (file.extension === "canvas") {
      const version = (this.canvasVersion.get(file) ?? 0) + 1;
      this.canvasVersion.set(file, version);
      vault
        .cachedRead(file)
        .then((data) => {
          if (
            !this.ready ||
            version !== this.canvasVersion.get(file) ||
            vault.getAbstractFileByPath(file.path) !== file
          )
            return;
          const nodes = JSON.parse(data).nodes as {
            type: string;
            file: string;
          }[];
          this.links.edges(
            file.path,
            nodes.filter((n) => n.type === "file").map((n) => n.file),
          );
          this.schedule();
        })
        .catch(this.error);
    } else
      this.links.edges(
        file.path,
        Object.keys(m.resolvedLinks[file.path] ?? {}),
      );
    this.schedule();
  }
  private rebuild() {
    this.links = new Links();
    const id = ++this.generation,
      files = this.app.vault.getFiles();
    let i = 0;
    const batch = () => {
      if (!this.ready || id !== this.generation) return;
      const end = Math.min(i + 400, files.length);
      while (i < end) {
        const f = files[i++];
        if (this.app.vault.getAbstractFileByPath(f.path) === f) this.index(f);
      }
      if (i < files.length) window.setTimeout(batch, 0);
      else this.schedule();
    };
    batch();
  }
  private async place(reset: boolean) {
    const w = this.app.workspace;
    this.clear();
    if (reset || this.inline) w.detachLeavesOfType(VIEW);
    const id = ++this.placement;
    if (!this.enabled) return;
    if (!this.inline) {
      const pos = this.settings.position;
      const leaf =
        w.getLeavesOfType(VIEW)[0] ??
        (pos === "left"
          ? w.getLeftLeaf(false)
          : pos === "right"
            ? w.getRightLeaf(false)
            : w.getLeaf("tab"));
      if (!leaf) throw Error();
      if (leaf.view.getViewType() !== VIEW)
        await leaf.setViewState({ type: VIEW, active: false });
      if (id !== this.placement || !this.ready) return;
      await w.revealLeaf(leaf);
    } else this.select(w.getActiveFile());
    this.schedule();
  }
  private schedule() {
    if (!this.ready) return;
    if (this.lastScheduled) return;
    this.lastScheduled = Date.now();
    this.timer = window.setTimeout(() => {
      this.lastScheduled = 0;
      this.render();
    }, 80);
  }
  private footerObserver?: MutationObserver;

  private footerTarget(view: MarkdownView) {
    // Keep out of the virtualized preview sections and editable CM document.
    const selector =
      view.getMode() === "preview"
        ? ".markdown-preview-view"
        : ".markdown-source-view .cm-sizer";
    return (
      Array.from(view.contentEl.querySelectorAll<HTMLElement>(selector)).find(
        (el) => !el.closest(".markdown-embed, .internal-embed, .cm-content"),
      ) ?? null
    );
  }

  private render() {
    const w = this.app.workspace,
      file = this.file;
    const view = w.getActiveViewOfType(MarkdownView);
    const pane = w.getLeavesOfType(VIEW)[0]?.view;
    const bottom = this.settings.position === "bottom";
    const top = this.settings.position === "top";
    this.footerObserver?.disconnect();
    this.footerObserver = undefined;
    if (!this.enabled || !file || (this.inline && view?.file !== file)) {
      this.clear();
      return;
    }
    const target = bottom
      ? this.footerTarget(view)
      : top
        ? view.contentEl
        : pane instanceof SeparatePaneView
          ? pane.contentEl
          : null;
    if (!target) this.clear();
    if (bottom) {
      // Obsidian can recreate the scroll container on a mode change.
      const Observer =
        view.contentEl.ownerDocument.defaultView.MutationObserver;
      this.footerObserver = new Observer((records) => {
        if (this.host && records.every((r) => this.host.contains(r.target)))
          return;
        if (
          this.footerTarget(view) !== target ||
          (target && this.host?.parentElement !== target)
        )
          this.schedule();
      });
      this.footerObserver.observe(view.contentEl, {
        childList: true,
        subtree: true,
      });
    }
    if (!target) return;
    if (
      !this.host ||
      this.host.parentElement !== (top ? target.parentElement : target)
    ) {
      this.clear();
      this.host = target.ownerDocument.createElement("div");
      this.host.className =
        "thex-host " +
        (bottom ? "thex-footer" : top ? "thex-inline" : "thex-pane");
      if (top) target.before(this.host);
      else target.append(this.host);
    }
    // Collapses the "scroll past end" space above the footer (see styles.css).
    if (bottom) target.classList.add(FOOTER_TARGET);
    ReactDOM.render(
      <Root
        key={file.path}
        plugin={this}
        file={file}
        revision={++this.revision}
      />,
      this.host,
    );
  }
  private clear() {
    if (this.host) {
      ReactDOM.unmountComponentAtNode(this.host);
      this.host.parentElement?.classList.remove(FOOTER_TARGET);
      this.host.remove();
      this.host = null;
    }
  }
  onunload() {
    this.footerObserver?.disconnect();
    this.ready = false;
    window.clearTimeout(this.timer);
    this.clear();
  }
}
