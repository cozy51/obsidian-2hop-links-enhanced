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
  const detached = [];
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
        openFile: async () => {},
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
const key = (el, key, init = {}) =>
  el.dispatchEvent(
    new window.KeyboardEvent("keydown", { key, bubbles: true, ...init }),
  );
const type = (text) => {
  $(".modal input").value = text;
  $(".modal input").oninput();
};
const saved = (v) =>
  JSON.parse(v.disk.json).virtualLinks.links.map((l) => [l.source, l.target]);
const menu = (sel) => {
  $(sel).dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true }));
  return menuItems.map((i) => i.title);
};

test("add from a PDF with the dialog, see both ends, remove, restart", async () => {
  const v = start(
    ["a.pdf", "試験/要領.md", "試験/評価.xlsx", "写真.png", "b.md"],
    undefined,
    { "b.md": { "a.pdf": 1 } },
  );
  await v.plugin.onload();
  const view = await v.open("a.pdf");
  // Docked below the PDF viewer; an existing Wiki link reaches the PDF.
  assert.equal(view.contentEl.nextSibling, $(".thex-host.thex-dock"));
  assert.match($(".thex-back").textContent, /b/);
  assert.equal($$("summary .thex-add").length, 2);
  $('summary .thex-add[aria-label^="Outgoing"]').click();
  assert($(".thex-host details").open, "the button does not fold the group");
  assert.equal($$(".thex-picker-row").length, 4, "itself is not offered");
  type("試験 xlsx");
  assert.equal($$(".thex-picker-row").length, 1);
  assert.equal($(".thex-picker-icon").dataset.icon, "table");
  type("試験");
  const input = $(".modal input");
  key(input, "Enter", { isComposing: true });
  assert($(".modal"), "IME confirmation is not a submit");
  key(input, "Enter", { shiftKey: true });
  key(input, "ArrowDown");
  key(input, "Enter", { shiftKey: true });
  assert.match($(".thex-picker-status").textContent, /2/);
  const rebuilds = v.rebuilds();
  key(input, "Enter");
  assert.equal($(".modal"), null);
  await wait(120);
  assert.equal(v.rebuilds(), rebuilds, "no index rebuild");
  assert.equal(v.plugin.links.reverse.get("a.pdf").size, 1);
  assert.equal($$(".thex-out.thex-virtual-only").length, 2);
  assert.equal($$(".thex-phantom > .thex-out + svg rect").length, 2);
  assert.equal($(".thex-back").closest(".thex-phantom"), null);
  // Replacing the card would leave its visibility observer on a dead node.
  const card = $(".thex-out.thex-virtual-only");
  for (const mark of [false, true]) {
    v.plugin.settings.virtualMark = mark;
    v.plugin.changed("virtualMark");
    await wait(120);
    assert(card.isConnected, "the card element is kept");
    assert.equal(!!card.closest(".thex-phantom"), mark);
    assert.equal($$(".thex-phantom rect").length, mark ? 2 : 0);
  }
  assert.match($(".thex-out .thex-routes").textContent, /⇢/);
  assert.deepEqual(saved(v), [
    ["a.pdf", "試験/要領.md"],
    ["a.pdf", "試験/評価.xlsx"],
  ]);
  $('summary .thex-add[aria-label^="Outgoing"]').click();
  assert.equal($$('.thex-picker-row[aria-disabled="true"]').length, 2);
  type("要領");
  key($(".modal input"), "Enter");
  assert($(".modal"), "a registered file cannot be added again");
  $(".modal select").value = "png";
  $(".modal select").onchange();
  type("");
  assert.equal($$(".thex-picker-row").length, 1);

  // Restart from the same data.json and look from the other end.
  v.plugin.onunload();
  assert.equal($(".modal"), null, "dialogs close with the plugin");
  const w = start(["a.pdf", "試験/要領.md", "試験/評価.xlsx"], v.disk);
  await w.plugin.onload();
  await w.open("試験/要領.md", MarkdownView);
  assert($(".markdown-preview-view > .thex-footer"));
  assert.match($(".thex-back").textContent, /a\.pdf/);
  assert(menu(".thex-back").includes("仮想リンクを削除（Back Link）"));
  menuItems.find((i) => i.title === "リンクの種類を確認").click();
  assert.match($(".modal").textContent, /a\.pdf → 試験\/要領\.md.*仮想リンク/s);
  $(".modal").remove();
  menuItems.find((i) => /Back Link/.test(i.title)).click();
  await wait(120);
  assert.equal($(".thex-back"), null);
  assert.deepEqual(saved(w), [["a.pdf", "試験/評価.xlsx"]]);
  assert.equal(w.files.length, 3);
  assert.deepEqual([...v.writes, ...w.writes], [], "no file was changed");
  for (const path of [...v.reads, ...w.reads]) assert.match(path, /\.md$/);
  w.plugin.onunload();
  assert.equal($(".thex-host"), null);
});

test("explorer menu, panel for unopened files, normal links stay normal", async () => {
  const v = start(["a.md", "b.xlsx", "c.docx"], undefined, {
    "a.md": { "b.xlsx": 1 },
  });
  await v.plugin.onload();
  await v.open("a.md", MarkdownView);
  assert($(".thex-out"));
  assert(!menu(".thex-out").some((title) => /削除/.test(title)));
  $(".thex-out strong").click();
  await wait(10);
  assert.equal(v.detached.length, 1, "no blank tab for external files");
  v.events["file-menu"](new Menu(), v.get("b.xlsx"));
  assert.equal(menuItems.length, 3);
  menuItems[1].click(); // back link: chosen file -> b.xlsx
  type("c.docx");
  key($(".modal input"), "Enter");
  menuItems[2].click();
  await wait(120);
  assert.deepEqual(saved(v), [["c.docx", "b.xlsx"]]);
  const pane = () => $(".thex-pane");
  assert.match(pane().querySelector("header").textContent, /b\.xlsx/);
  assert.equal(pane().querySelectorAll(".thex-back").length > 0, true);
  // Focusing the panel must clear neither the panel nor the footer.
  v.activate(v.pane().view);
  v.events["file-open"](null);
  await wait(120);
  assert(pane());
  assert($(".thex-footer"));
  await v.open("a.md", MarkdownView);
  assert.match(pane().querySelector("header").textContent, /· a/);
  // Without group headings the buttons move to the header.
  v.plugin.settings.group = "none";
  v.plugin.changed("group");
  await wait(120);
  assert.equal($$(".thex-footer header .thex-add").length, 2);
  v.plugin.settings.virtual = false;
  v.plugin.changed("virtual");
  await wait(120);
  assert.equal($(".thex-add"), null);
  assert.equal(v.plugin.registered.get("addOut").checkCallback(true), false);
  assert.deepEqual(saved(v), [["c.docx", "b.xlsx"]], "data is kept");
  v.plugin.onunload();
});

test("rename, folder move, deletion, relink and external sync", async () => {
  const v = start(["a.md", "旧/b.pdf", "c.pdf"]);
  await v.plugin.onload();
  await v.open("a.md", MarkdownView);
  v.plugin.addVirtual([{ source: "a.md", target: "旧/b.pdf" }]);
  const b = v.get("旧/b.pdf");
  b.move("新/b.pdf");
  v.events.rename({ path: "新" }, "旧");
  v.events.rename(b, "旧/b.pdf");
  await wait(120);
  assert.deepEqual(saved(v), [["a.md", "新/b.pdf"]]);
  assert.match($(".thex-out").textContent, /b\.pdf/);
  v.files.splice(v.files.indexOf(b), 1);
  v.events.delete(b);
  await wait(120);
  assert.equal($(".thex-card"), null);
  assert.match($(".thex-broken").textContent, /新\/b\.pdf/);
  assert.deepEqual(saved(v), [["a.md", "新/b.pdf"]], "deletion keeps the link");
  $(".thex-broken button").click();
  [...$$(".modal button")].find((el) => el.textContent === "再設定").click();
  const picker = $$(".modal")[1];
  assert.equal(picker.querySelector("input").value, "b");
  picker.querySelector("input").value = "c.pdf";
  picker.querySelector("input").oninput();
  key(picker.querySelector("input"), "Enter");
  await wait(120);
  assert.match($(".modal").textContent, /リンク切れはありません/);
  assert.deepEqual(saved(v), [["a.md", "c.pdf"]]);
  assert.match($(".thex-out").textContent, /c\.pdf/);
  // An older version on another device saves data without virtualLinks.
  const settings = v.plugin.settings;
  v.disk.json = JSON.stringify({ depth: 3 });
  await v.plugin.onExternalSettingsChange();
  await wait(120);
  assert.equal(v.plugin.settings, settings);
  assert.equal(settings.depth, 3);
  assert.deepEqual(saved(v), [["a.md", "c.pdf"]]);
  v.disk.json = "{broken";
  await v.plugin.onExternalSettingsChange();
  assert.equal(v.plugin.virtual.size, 1);
  assert.deepEqual(v.writes, []);
  v.plugin.onunload();
});

test("settings: counts, export and import", async () => {
  const v = start(["a.md", "b.pdf"]);
  await v.plugin.onload();
  v.plugin.addVirtual([
    { source: "a.md", target: "b.pdf" },
    { source: "a.md", target: "gone.pdf" },
  ]);
  v.plugin.tab.display();
  const row = (name) => settingRows.filter((r) => r.name === name).pop();
  assert.equal(row("登録リンク数").desc, "2");
  assert.equal(row("リンク切れ").desc, "1");
  row("リンク切れ").click();
  assert.match($(".modal").textContent, /gone\.pdf/);
  await row("JSONエクスポート").click();
  assert.equal(v.writes.length, 1);
  const [op, path, json] = v.writes[0];
  assert.equal(op, "create");
  assert.match(path, /^2hop-virtual-links-\d{17}\.json$/);
  v.plugin.removeVirtual([{ source: "a.md", target: "b.pdf" }]);
  v.plugin.importLinks(json);
  assert.match(
    notices.at(-1),
    /追加しました: 1\n重複.*: 1\n無効.*: 0\nリンク切れ: 1/,
  );
  assert.throws(() => v.plugin.importLinks("[]"));
  await wait(10);
  assert.equal(saved(v).length, 2);
  v.plugin.onunload();
  window.close();
});
