import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
const require = createRequire(import.meta.url);
const { window } = new JSDOM("<body></body>", { pretendToBeVisual: true });
const { document } = window;
Object.assign(globalThis, {
  window,
  document,
  IntersectionObserver: class {
    observe() {}
    disconnect() {}
  },
});
window.confirm = () => true;
const notices = [],
  settingRows = [];
let menuItems = [];
class TFile {
  constructor(path) {
    this.move(path);
    this.stat = { mtime: 1, ctime: 1, size: 10 };
  }
  move(path) {
    const name = path.split("/").pop();
    this.path = path;
    this.extension = name.split(".").pop();
    this.basename = name.slice(0, -this.extension.length - 1);
    this.parent = { path: path.split("/").slice(0, -1).join("/") || "/" };
  }
}
class ItemView {
  constructor(leaf) {
    this.leaf = leaf;
    this.containerEl = document.body.appendChild(document.createElement("div"));
    this.contentEl = this.containerEl.appendChild(
      document.createElement("div"),
    );
  }
}
class FileView extends ItemView {
  getViewType() {
    return "file";
  }
}
class MarkdownView extends FileView {
  getMode() {
    return "preview";
  }
}
class Modal {
  constructor() {
    this.containerEl = document.createElement("div");
    this.containerEl.className = "modal";
    this.contentEl = this.containerEl.appendChild(
      document.createElement("div"),
    );
  }
  setTitle(title) {
    this.title = title;
  }
  open() {
    document.body.append(this.containerEl);
    this.onOpen?.();
  }
  close() {
    this.containerEl.remove();
    this.onClose?.();
  }
}
class Menu {
  constructor() {
    menuItems = [];
  }
  addItem(fn) {
    const item = {
      setTitle(v) {
        item.title = v;
        return item;
      },
      setIcon: () => item,
      onClick(v) {
        item.click = v;
        return item;
      },
    };
    fn(item);
    menuItems.push(item);
  }
  showAtMouseEvent() {}
}
/** Accepts any chained call and records names, descriptions and buttons. */
class Setting {
  constructor() {
    settingRows.push(this);
    const control = new Proxy(
      { inputEl: {} },
      {
        get: (o, k) =>
          k in o
            ? o[k]
            : (v) => {
                if (k === "onClick") this.click = v;
                return control;
              },
      },
    );
    for (const k of ["Dropdown", "Toggle", "Text", "TextArea", "Button"])
      this["add" + k] = (fn) => (fn(control), this);
    this.addColorPicker = this.addText;
  }
  setName(v) {
    this.name = v;
    return this;
  }
  setDesc(v) {
    this.desc = v;
    return this;
  }
}
const api = {
  TFile,
  ItemView,
  FileView,
  MarkdownView,
  Modal,
  Menu,
  Setting,
  Platform: { isDesktopApp: false },
  setIcon: (el, name) => (el.dataset.icon = name),
  Notice: class {
    constructor(text) {
      notices.push(text);
    }
  },
  PluginSettingTab: class {
    constructor() {
      this.containerEl = {
        empty() {},
        createEl() {},
        ownerDocument: document,
      };
    }
  },
  Plugin: class {
    registered = new Map();
    addCommand(c) {
      this.registered.set(c.id, c);
    }
    removeCommand(id) {
      this.registered.delete(id);
    }
    addSettingTab(tab) {
      this.tab = tab;
    }
    registerHoverLinkSource() {}
    registerView(id, factory) {
      this.factory = factory;
    }
    registerEvent() {}
  },
};
const Module = require("node:module"),
  load = Module._load;
Module._load = function (name, ...args) {
  return name === "obsidian" ? api : load.call(this, name, ...args);
};
const channel = globalThis.MessageChannel;
globalThis.MessageChannel = undefined;
const Enhanced = require(
  process.env.TEST_BUNDLE ? "../main.js" : "../src/main.tsx",
).default;
Module._load = load;
globalThis.MessageChannel = channel;

/** Vault whose mutating calls are recorded, with a persistent data.json. */
function start(paths, disk = { json: null }, resolved = {}) {
  document.body.replaceChildren();
  const files = paths.map((p) => new TFile(p));
  const events = {},
    writes = [],
    reads = [];
  const on = (name, fn) => (events[name] = fn);
  const plugin = new Enhanced();
  let active = null,
    fileView = null,
    pane = null,
    rebuilds = 0;
  const detached = [],
    opened = [];
  const createPane = () =>
    (pane = {
      view: { getViewType: () => "empty" },
      async setViewState() {
        this.view = plugin.factory(this);
      },
    });
  const record =
    (name) =>
    async (...args) => {
      writes.push([name, ...args]);
    };
  plugin.loadData = async () => JSON.parse(disk.json);
  plugin.saveData = async (d) => {
    disk.json = JSON.stringify(d);
  };
  plugin.app = {
    workspace: {
      on,
      onLayoutReady: (fn) => fn(),
      getActiveFile: () => active?.file ?? null,
      getActiveViewOfType: (type) => (active instanceof type ? active : null),
      detachLeavesOfType: () => {
        pane?.view.containerEl.remove();
        pane = null;
      },
      getLeavesOfType: () => (pane ? [pane] : []),
      getRightLeaf: createPane,
      getLeftLeaf: createPane,
      getLeaf: () => ({
        view: { getViewType: () => "empty" },
        openFile: async (f) => opened.push("tab: " + f.path),
        detach: () => detached.push(1),
      }),
      revealLeaf: async () => {},
      trigger() {},
    },
    vault: {
      on,
      getFiles: () => (rebuilds++, files),
      getAbstractFileByPath: (p) => files.find((f) => f.path === p) ?? null,
      cachedRead: async (f) => (reads.push(f.path), "本文"),
      getResourcePath: (f) => f.path,
      create: record("create"),
      modify: record("modify"),
      process: record("process"),
      delete: record("delete"),
      rename: record("rename"),
    },
    fileManager: { trashFile: record("trash"), renameFile: record("rename") },
    metadataCache: {
      on,
      getFileCache: () => null,
      resolvedLinks: resolved,
      unresolvedLinks: {},
    },
  };
  const get = (p) => files.find((f) => f.path === p);
  return {
    plugin,
    files,
    events,
    writes,
    reads,
    disk,
    detached,
    opened,
    get,
    rebuilds: () => rebuilds,
    pane: () => pane,
    activate(view) {
      active = view;
    },
    async open(path, View = FileView) {
      const leaf = {};
      fileView?.containerEl.remove();
      active = fileView = leaf.view = new View(leaf);
      active.file = get(path);
      if (View === MarkdownView)
        active.contentEl.innerHTML =
          '<div class="markdown-preview-view"></div>';
      events["file-open"]?.(active.file);
      await wait(120);
      return active;
    },
  };
}
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const menu = (sel) => {
  $(sel).dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true }));
  return menuItems.map((i) => i.title);
};

test("a note's link to a PDF is virtual at both ends, and read-only", async () => {
  const legacy = { version: 1, links: [{ source: "c.xlsx", target: "a.pdf" }] };
  const v = start(
    ["a.pdf", "b.md", "c.xlsx", "n.md"],
    { json: JSON.stringify({ virtualLinks: legacy }) },
    { "b.md": { "a.pdf": 1, "n.md": 1 } },
  );
  await v.plugin.onload();
  const view = await v.open("a.pdf");
  // Docked below the PDF viewer.
  assert.equal(view.contentEl.nextSibling, $(".thex-host.thex-dock"));
  assert($(".thex-phantom > .thex-back + svg rect"));
  assert.equal($(".thex-back .thex-virtual").textContent, "仮想");
  assert.equal($(".thex-back .thex-routes").textContent, "a.pdf ⇢ b");
  assert.equal($$(".thex-card").length, 2, "v1.1 registrations are not shown");
  const titles = menu(".thex-back");
  assert(!titles.some((title) => /追加|削除/.test(title)), titles.join());
  assert(!$(".thex-host").textContent.includes("＋"));
  menuItems.find((i) => i.title === "リンクの種類を確認").click();
  assert.equal($(".modal").textContent, "b.md → a.pdf仮想リンク");
  // The way back from a PDF to the note: a new tab, or the PDF's own tab.
  $(".thex-back strong").click();
  assert.deepEqual(v.opened, ["tab: b.md"]);
  view.leaf.openFile = async (file) => v.opened.push("same: " + file.path);
  menuItems.find((i) => i.title === "ノートを開く").click();
  assert.equal(v.opened[1], "same: b.md");
  // Replacing the card would leave its visibility observer on a dead node.
  const card = $(".thex-back.thex-virtual-only");
  for (const mark of [false, true]) {
    v.plugin.settings.virtualMark = mark;
    v.plugin.changed("virtualMark");
    await wait(120);
    assert(card.isConnected, "the card element is kept");
    assert.equal(!!card.closest(".thex-phantom"), mark);
    assert.equal(!!card.querySelector(".thex-virtual-arrow"), mark);
  }
  assert.deepEqual(JSON.parse(v.disk.json).virtualLinks, legacy);
  // The same link from the note; note to note stays solid.
  await v.open("b.md", MarkdownView);
  assert($(".markdown-preview-view > .thex-footer"));
  const phantom = $$(".thex-phantom strong").map((el) => el.textContent);
  assert.deepEqual(phantom, ["a.pdf"]);
  assert.equal($$("article.thex-out").length, 2);
  assert.deepEqual(v.writes, [], "no file was changed");
  for (const path of v.reads) assert.match(path, /\.md$/);
  v.plugin.onunload();
  assert.equal($(".thex-host"), null);
  assert.equal($(".modal"), null, "dialogs close with the plugin");
});

test("panel for files that Obsidian cannot open, rename and sync", async () => {
  const v = start(["a.md", "b.xlsx"], undefined, { "a.md": { "b.xlsx": 1 } });
  await v.plugin.onload();
  await v.open("a.md", MarkdownView);
  $(".thex-out strong").click();
  await wait(10);
  assert.equal(v.detached.length, 1, "no blank tab for external files");
  v.events["file-menu"](new Menu(), v.get("b.xlsx"));
  assert.deepEqual(
    menuItems.map((i) => i.title),
    ["関連ファイルをサイドパネルに表示"],
  );
  menuItems[0].click();
  await wait(120);
  const header = () => $(".thex-pane header").textContent;
  assert.match(header(), /b\.xlsx/);
  assert($(".thex-pane .thex-back"));
  // Focusing the panel must clear neither the panel nor the footer.
  v.activate(v.pane().view);
  v.events["file-open"](null);
  await wait(120);
  assert($(".thex-pane .thex-card"));
  assert($(".thex-footer"));
  await v.open("a.md", MarkdownView);
  assert.match(header(), /· a/);
  const b = v.get("b.xlsx");
  b.move("新/z.xlsx");
  v.plugin.app.metadataCache.resolvedLinks["a.md"] = { "新/z.xlsx": 1 };
  v.events.rename(b, "b.xlsx");
  v.events.resolve(v.get("a.md"));
  await wait(120);
  assert.match($(".thex-footer .thex-out").textContent, /z\.xlsx/);
  const settings = v.plugin.settings;
  // Data synced from a version that does not know the v1.1 links.
  const legacy = { version: 1, links: [] };
  v.disk.json = JSON.stringify({ virtualLinks: legacy });
  await v.plugin.onExternalSettingsChange();
  v.disk.json = JSON.stringify({ depth: 3 });
  await v.plugin.onExternalSettingsChange();
  assert.equal(v.plugin.settings, settings);
  assert.equal(settings.depth, 3);
  await wait(10);
  assert.deepEqual(JSON.parse(v.disk.json).virtualLinks, legacy);
  v.disk.json = "{broken";
  await v.plugin.onExternalSettingsChange();
  assert.equal(settings.depth, 3);
  v.plugin.tab.display();
  assert(settingRows.some((r) => r.name === "仮想リンクを識別表示"));
  v.plugin.onunload();
  window.close();
});
