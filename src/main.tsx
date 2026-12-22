import {
  Plugin,
  MarkdownView,
  ItemView,
  FileView,
  Modal,
  TFile,
  Notice,
  WorkspaceLeaf,
} from "obsidian";
import React from "react";
import ReactDOM from "react-dom";
import { Links } from "./links";
import { VirtualLinks } from "./virtual";
import { displayName } from "./files";
import { FilePicker } from "./ui/FilePicker";
import { TwohopSettingTab } from "./settings/TwohopSettingTab";
import { restore, saveSettings, Key } from "./settings";
import { translator } from "./i18n";
import { VIEW, SeparatePaneView } from "./ui/SeparatePaneView";
import Root from "./ui/TwohopLinksRootView";

const FOOTER_TARGET = "thex-has-footer";
type Slot = "inline" | "pane";
type Pair = { source: string; target: string };

export default class Enhanced extends Plugin {
  settings = restore(null);
  virtual = new VirtualLinks();
  links = new Links(this.virtual);
  source: WorkspaceLeaf | null = null;
  file: TFile | null = null;
  /** File picked explicitly for the pane; the active file otherwise. */
  private focus: TFile | null = null;
  private hosts: Partial<Record<Slot, HTMLElement>> = {};
  private modals: Modal[] = [];
  private saving = false;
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
    this.persist();
    if (key === "language") this.commands(true);
    if (!this.ready) return;
    if (key === "keys" || key === "property") this.rebuild();
    if (key === "position") this.place(true).catch(this.error);
    else this.schedule();
  }
  private persist() {
    if (this.saving) return; // The queued save picks up this change as well.
    this.saving = true;
    this.pending = this.pending
      .then(() => {
        this.saving = false;
        return saveSettings(this);
      })
      .catch(this.error);
  }
  private restoreData(data: Record<string, unknown> | null) {
    // Keep the object: open setting tabs hold a reference to it.
    Object.assign(this.settings, restore(data));
    this.virtual.load(data?.virtualLinks);
  }
  /** Called when a sync service replaces data.json. */
  async onExternalSettingsChange() {
    await this.pending;
    let data: Record<string, unknown> | null;
    try {
      data = await this.loadData();
    } catch {
      return; // Partially synced: keep what is in memory.
    }
    if (!data) return;
    const { position } = this.settings;
    // An older plugin version on another device drops the links it doesn't
    // know about. Absence is therefore never treated as deletion.
    const dropped =
      !("virtualLinks" in data) &&
      (this.virtual.size > 0 || this.virtual.locked) &&
      this.virtual.toJSON();
    this.restoreData(dropped ? { ...data, virtualLinks: dropped } : data);
    if (dropped) this.persist();
    this.commands(true);
    if (!this.ready) return;
    this.rebuild();
    if (position !== this.settings.position) this.place(true).catch(this.error);
  }

  exists(path: string) {
    return !!this.app.vault.getAbstractFileByPath(path);
  }
  brokenLinks() {
    return this.virtual.broken((path) => this.exists(path));
  }
  show(modal: Modal, onClose?: () => void) {
    this.modals = this.modals.filter((m) => m.containerEl.isConnected);
    this.modals.push(modal);
    if (onClose) {
      const close = modal.onClose;
      modal.onClose = () => {
        close.call(modal);
        onClose();
      };
    }
    modal.open();
  }
  private unlocked() {
    if (this.virtual.locked) new Notice(this.t("locked"));
    return !this.virtual.locked;
  }
  private edited(...messages: [key: string, count: number][]) {
    this.persist();
    this.schedule();
    new Notice(messages.map(([k, n]) => this.t(k) + ": " + n).join("\n"));
  }
  pickLinks(direction: "out" | "back", file: TFile) {
    if (!this.unlocked()) return;
    const pair = (other: TFile): Pair =>
      direction === "out"
        ? { source: file.path, target: other.path }
        : { source: other.path, target: file.path };
    this.show(
      new FilePicker(this, {
        title:
          this.t(direction === "out" ? "addOut" : "addBack") +
          ": " +
          displayName(file),
        multiple: true,
        exclude: (other) => other.path === file.path,
        registered: (other) => {
          const { source, target } = pair(other);
          return !!this.virtual.get(source, target);
        },
        note: (other) => {
          const { source, target } = pair(other);
          return this.links.forward.get(source)?.has(target)
            ? this.t("hasNormal")
            : "";
        },
        onChoose: (files) => this.addVirtual(files.map(pair)),
      }),
    );
  }
  addVirtual(pairs: Pair[]) {
    if (!this.unlocked()) return;
    this.edited([
      "added",
      pairs.filter((l) => this.virtual.add(l.source, l.target)).length,
    ]);
  }
  /** Only ever edits plugin data; neither linked file is touched. */
  removeVirtual(pairs: Pair[]) {
    if (!this.unlocked()) return;
    this.edited([
      "removed",
      pairs.filter((l) => this.virtual.remove(l.source, l.target)).length,
    ]);
  }
  relink(missing: string, file: TFile) {
    if (!this.unlocked()) return;
    const { changed, skipped } = this.virtual.rename(missing, file.path);
    this.edited(
      ["relink", changed],
      ...(skipped ? ([["skipped", skipped]] as [string, number][]) : []),
    );
  }
  async exportLinks() {
    try {
      if (!this.unlocked()) return;
      const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 17);
      const path = "2hop-virtual-links-" + stamp + ".json";
      await this.app.vault.create(path, this.virtual.export());
      new Notice(this.t("exported") + ": " + path);
    } catch {
      this.error();
    }
  }
  importLinks(json: string) {
    if (!this.unlocked()) return;
    const { added, duplicates, invalid } = this.virtual.import(json);
    this.edited(
      ["added", added],
      ["duplicates", duplicates],
      ["invalid", invalid],
      ["broken", this.brokenLinks().length],
    );
  }
  /** Shows any file in the pane, even one that Obsidian cannot open. */
  async showRelated(file: TFile) {
    try {
      this.enabled = true;
      this.focus = file;
      await this.openPane();
    } catch {
      this.error();
    }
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
    for (const [id, run] of [
      ["addOut", (f: TFile) => this.pickLinks("out", f)],
      ["addBack", (f: TFile) => this.pickLinks("back", f)],
      ["showRelated", (f: TFile) => this.showRelated(f)],
    ] as const) {
      if (replace) this.removeCommand(id);
      this.addCommand({
        id,
        name: this.t(id),
        checkCallback: (checking) => {
          const file = this.focus ?? this.file;
          if (!file || (id !== "showRelated" && !this.settings.virtual))
            return false;
          if (!checking) run(file);
          return true;
        },
      });
    }
  }
  async onload() {
    this.restoreData(await this.loadData());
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
          // Third-party viewers do not always extend FileView.
          const file = (leaf?.view as FileView | undefined)?.file;
          if (file instanceof TFile) this.select(file);
        }),
      );
      this.registerEvent(
        w.on("file-menu", (menu, file) => {
          if (!(file instanceof TFile)) return;
          const item = (id: string, icon: string, run: () => void) =>
            menu.addItem((i) =>
              i.setTitle(this.t(id)).setIcon(icon).onClick(run),
            );
          if (this.settings.virtual) {
            item("addOut", "link", () => this.pickLinks("out", file));
            item("addBack", "link", () => this.pickLinks("back", file));
          }
          item("showRelated", "network", () => this.showRelated(file));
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
          // Virtual links stay: the file may come back (sync, undo).
          this.links.remove(file.path);
          if (file === this.focus) this.focus = null;
          if (file === this.file) {
            this.file = null;
            this.clear();
          }
          this.schedule();
        }),
      );
      this.registerEvent(
        vault.on("rename", (file, old) => {
          if (
            this.virtual.rename(old, file.path, !(file instanceof TFile))
              .changed
          )
            this.persist();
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
    if (!file) {
      // A panel or graph took the focus; renderInline checks what is open.
      this.schedule();
      return;
    }
    this.focus = null;
    if (file !== this.file) this.clear();
    this.file = file;
    const view = this.fileView();
    if (view) this.source = view.leaf;
    this.schedule();
  }
  /** View of the current file, also while a panel has the focus. */
  private fileView() {
    const active = this.app.workspace.getActiveViewOfType(
      ItemView,
    ) as FileView | null;
    if (active?.file) return active;
    const last = this.source?.view as FileView | undefined;
    return last?.file && last.contentEl.isConnected ? last : null;
  }
  private get inline() {
    return ["top", "bottom"].includes(this.settings.position);
  }
  private index(file: TFile) {
    const { metadataCache: m, vault } = this.app;
    // Every format is a node; only notes and canvases are read for links.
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
    } else if (file.extension === "md")
      this.links.edges(
        file.path,
        Object.keys(m.resolvedLinks[file.path] ?? {}),
      );
    this.schedule();
  }
  private rebuild() {
    this.links = new Links(this.virtual);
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
    this.focus = null;
    ++this.placement;
    if (!this.enabled) return;
    if (this.inline) this.select(w.getActiveFile());
    else await this.openPane();
    this.schedule();
  }
  private async openPane() {
    const w = this.app.workspace,
      pos = this.settings.position,
      id = ++this.placement;
    const leaf =
      w.getLeavesOfType(VIEW)[0] ??
      (pos === "left"
        ? w.getLeftLeaf(false)
        : pos === "tab"
          ? w.getLeaf("tab")
          : w.getRightLeaf(false));
    if (!leaf) throw Error();
    if (leaf.view.getViewType() !== VIEW)
      await leaf.setViewState({ type: VIEW, active: false });
    if (id !== this.placement || !this.ready) return;
    await w.revealLeaf(leaf);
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
    this.footerObserver?.disconnect();
    this.footerObserver = undefined;
    const pane = this.app.workspace.getLeavesOfType(VIEW)[0]?.view;
    const root = this.focus ?? this.file;
    if (this.enabled && root && pane instanceof SeparatePaneView)
      this.mount("pane", root, "thex-pane", pane.contentEl);
    else this.clear("pane");
    this.renderInline();
  }
  private renderInline() {
    const view = this.fileView(),
      file = this.file;
    if (!this.enabled || !this.inline || !file || view?.file !== file) {
      this.clear("inline");
      return;
    }
    const content = view.contentEl;
    if (this.settings.position === "top") {
      this.mount("inline", file, "thex-inline", content.parentElement, (host) =>
        content.before(host),
      );
      return;
    }
    if (!(view instanceof MarkdownView)) {
      // PDF, canvas, image... have no document end to append to.
      this.mount(
        "inline",
        file,
        "thex-inline thex-dock",
        content.parentElement,
        (host) => content.after(host),
      );
      return;
    }
    const target = this.footerTarget(view);
    // Obsidian can recreate the scroll container on a mode change.
    const Observer = content.ownerDocument.defaultView.MutationObserver;
    this.footerObserver = new Observer((records) => {
      const host = this.hosts.inline;
      if (host && records.every((r) => host.contains(r.target))) return;
      if (
        this.footerTarget(view) !== target ||
        (target && host?.parentElement !== target)
      )
        this.schedule();
    });
    this.footerObserver.observe(content, { childList: true, subtree: true });
    if (!target) {
      this.clear("inline");
      return;
    }
    this.mount("inline", file, "thex-footer", target);
    // Collapses the "scroll past end" space above the footer (see styles.css).
    target.classList.add(FOOTER_TARGET);
  }
  private mount(
    slot: Slot,
    file: TFile,
    className: string,
    parent: HTMLElement,
    insert = (host: HTMLElement) => parent.append(host),
  ) {
    className = "thex-host " + className;
    let host = this.hosts[slot];
    if (host?.parentElement !== parent || host.className !== className) {
      this.clear(slot);
      host = parent.ownerDocument.createElement("div");
      host.className = className;
      insert(host);
      this.hosts[slot] = host;
    }
    ReactDOM.render(
      <Root
        key={file.path}
        plugin={this}
        file={file}
        revision={++this.revision}
      />,
      host,
    );
  }
  private clear(...slots: Slot[]) {
    for (const slot of slots.length ? slots : (["inline", "pane"] as const)) {
      const host = this.hosts[slot];
      if (!host) continue;
      ReactDOM.unmountComponentAtNode(host);
      host.parentElement?.classList.remove(FOOTER_TARGET);
      host.remove();
      delete this.hosts[slot];
    }
  }
  onunload() {
    this.footerObserver?.disconnect();
    this.ready = false;
    window.clearTimeout(this.timer);
    this.clear();
    for (const modal of this.modals)
      if (modal.containerEl.isConnected) modal.close();
  }
}
