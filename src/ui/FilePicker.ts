import { Modal, setIcon, TFile } from "obsidian";
import type Enhanced from "../main";
import { fileIcon } from "../files";

const LIMIT = 200;
const fold = (s: string) => s.normalize("NFKC").toLowerCase();

export type PickerOptions = {
  title: string;
  multiple?: boolean;
  query?: string;
  /** Files that must not appear at all. */
  exclude?: (file: TFile) => boolean;
  registered?: (file: TFile) => boolean;
  note?: (file: TFile) => string;
  onChoose: (files: TFile[]) => void;
};

/** Every space-separated word must occur in the path; name matches first. */
export function filterFiles<T extends { name: string; path: string }>(
  items: T[],
  query: string,
) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const names: T[] = [],
    paths: T[] = [];
  for (const item of items) {
    if (words.every((word) => item.name.includes(word))) names.push(item);
    else if (words.every((word) => item.path.includes(word))) paths.push(item);
  }
  return names.concat(paths);
}

export class FilePicker extends Modal {
  private items: { file: TFile; name: string; path: string; ext: string }[];
  private shown: TFile[] = [];
  private selected = new Set<TFile>();
  private active = 0;
  private input: HTMLInputElement;
  private ext: HTMLSelectElement;
  private list: HTMLElement;
  private status: HTMLElement;
  private submit: HTMLButtonElement;

  constructor(
    private plugin: Enhanced,
    private options: PickerOptions,
  ) {
    super(plugin.app);
    this.items = plugin.app.vault
      .getFiles()
      .filter((file) => !options.exclude?.(file))
      .sort((a, b) => b.stat.mtime - a.stat.mtime)
      .map((file) => ({
        file,
        name: fold(file.path.split("/").pop()!),
        path: fold(file.path),
        ext: file.extension.toLowerCase(),
      }));
  }
  private el<K extends keyof HTMLElementTagNameMap>(
    parent: HTMLElement,
    tag: K,
    className = "",
    text = "",
  ) {
    const el = parent.ownerDocument.createElement(tag);
    el.className = className;
    el.textContent = text;
    parent.append(el);
    return el;
  }
  onOpen() {
    const t = this.plugin.t,
      root = this.contentEl;
    this.setTitle(this.options.title);
    root.classList.add("thex-picker");
    const bar = this.el(root, "div", "thex-picker-bar");
    this.input = this.el(bar, "input");
    this.input.type = "search";
    this.input.placeholder = t("search");
    this.input.setAttribute("aria-label", t("search"));
    this.input.setAttribute("role", "combobox");
    this.input.setAttribute("aria-expanded", "true");
    this.input.setAttribute("aria-controls", "thex-picker-list");
    this.input.value = this.options.query ?? "";
    this.ext = this.el(bar, "select", "dropdown");
    this.ext.setAttribute("aria-label", t("extension"));
    const all = this.el(
      this.ext,
      "option",
      "",
      t("extension") + ": " + t("all"),
    );
    all.value = "*";
    for (const ext of [...new Set(this.items.map((i) => i.ext))].sort())
      this.el(this.ext, "option", "", ext || t("noExtension")).value = ext;
    this.list = this.el(root, "div", "thex-picker-list");
    this.list.id = "thex-picker-list";
    this.list.setAttribute("role", "listbox");
    if (this.options.multiple)
      this.list.setAttribute("aria-multiselectable", "true");
    this.el(root, "small", "", this.options.multiple ? t("pickHint") : "");
    const foot = this.el(root, "div", "thex-picker-bar");
    this.status = this.el(foot, "span", "thex-picker-status");
    this.status.setAttribute("aria-live", "polite");
    this.el(foot, "button", "", t("cancel")).onclick = () => this.close();
    this.submit = this.el(
      foot,
      "button",
      "mod-cta",
      t(this.options.multiple ? "add" : "choose"),
    );
    this.submit.onclick = () => this.finish();
    this.input.oninput = this.ext.onchange = () => {
      this.active = 0;
      this.draw();
    };
    this.input.onkeydown = (e) => {
      // Enter also confirms Japanese input conversion.
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const step = e.key === "ArrowDown" ? 1 : -1,
          n = this.shown.length;
        if (n) this.active = (this.active + step + n) % n;
        this.mark();
      } else if (e.key === "Enter" && e.shiftKey && this.options.multiple)
        this.toggle(this.shown[this.active]);
      else if (e.key === "Enter") this.finish();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    this.draw();
    this.input.focus();
    this.input.select();
  }
  onClose() {
    this.contentEl.replaceChildren();
  }
  private toggle(file: TFile | undefined) {
    if (!file || this.options.registered?.(file)) return;
    if (!this.selected.delete(file)) {
      if (!this.options.multiple) this.selected.clear();
      this.selected.add(file);
    }
    this.mark();
  }
  private finish() {
    let files = [...this.selected];
    const current = this.shown[this.active];
    if (!files.length && current && !this.options.registered?.(current))
      files = [current];
    if (!files.length) return;
    this.close();
    this.options.onChoose(files);
  }
  private draw() {
    const t = this.plugin.t,
      ext = this.ext.value;
    const matches = filterFiles(
      ext === "*" ? this.items : this.items.filter((i) => i.ext === ext),
      this.input.value,
    );
    this.shown = matches.slice(0, LIMIT).map((i) => i.file);
    this.list.replaceChildren();
    this.shown.forEach((file, i) => {
      const row = this.el(this.list, "div", "thex-picker-row");
      row.id = "thex-picker-" + i;
      row.setAttribute("role", "option");
      const icon = this.el(row, "span", "thex-picker-icon");
      setIcon(icon, fileIcon(file));
      const text = this.el(row, "span", "thex-picker-text");
      const slash = file.path.lastIndexOf("/");
      this.el(text, "span", "", file.path.slice(slash + 1));
      this.el(text, "small", "", slash < 0 ? "/" : file.path.slice(0, slash));
      if (this.options.registered?.(file)) {
        row.setAttribute("aria-disabled", "true");
        this.el(row, "span", "thex-picker-note", t("registered"));
      } else {
        const note = this.options.note?.(file);
        if (note) this.el(row, "span", "thex-picker-note", note);
      }
      row.onclick = () => {
        this.active = i;
        this.toggle(file);
        this.mark();
        this.input.focus();
      };
      row.ondblclick = () => {
        if (!this.options.multiple) this.finish();
      };
    });
    if (!matches.length) this.el(this.list, "p", "", t("noMatch"));
    if (matches.length > LIMIT)
      this.el(
        this.list,
        "p",
        "",
        t("moreMatches") + ": " + (matches.length - LIMIT),
      );
    this.mark();
  }
  private mark() {
    this.shown.forEach((file, i) => {
      const row = this.list.children[i];
      row.classList.toggle("is-active", i === this.active);
      row.setAttribute("aria-selected", String(this.selected.has(file)));
    });
    const row = this.shown.length ? this.list.children[this.active] : null;
    this.input.setAttribute("aria-activedescendant", row?.id ?? "");
    row?.scrollIntoView?.({ block: "nearest" });
    this.status.textContent =
      this.plugin.t("selected") + ": " + this.selected.size;
  }
}
