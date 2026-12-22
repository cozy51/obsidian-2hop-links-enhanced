import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
const require = createRequire(import.meta.url);
const { window } = new JSDOM("<div><main></main></div>", {
  pretendToBeVisual: true,
});
const { document } = window;
Object.assign(globalThis, {
  window,
  document,
  IntersectionObserver: class {
    observe() {}
    disconnect() {}
  },
});
const commands = new Map(),
  events = {};
class Plugin {
  loadData() {
    return {};
  }
  addCommand(c) {
    commands.set(c.id, c);
  }
  removeCommand(id) {
    commands.delete(id);
  }
  addSettingTab() {}
  registerHoverLinkSource(id, options) {
    this.hoverOptions = options;
  }
  registerView(id, factory) {
    this.factory = factory;
  }
  registerEvent() {}
}
class MarkdownView {}
const api = {
  Plugin,
  MarkdownView,
  ItemView: class {
    constructor(leaf) {
      this.contentEl = document.body.appendChild(
        document.createElement("aside"),
      );
      this.contentEl.id = leaf.position;
    }
  },
  PluginSettingTab: class {},
  Modal: class {},
  TFile: class {},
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
test("note switching, unresolved links, list, commands, theme inheritance and cleanup", async () => {
  const css = document.createElement("style");
  css.textContent = readFileSync("styles.css", "utf8");
  document.head.append(css);
  const plugin = new Enhanced();
  const files = ["A", "B", "C", "D"].map((path) => ({
    path,
    basename: path,
    extension: "md",
    stat: { mtime: 1 },
  }));
  const view = Object.assign(new MarkdownView(), {
    file: files[0],
    getMode: () => "preview",
    contentEl: document.querySelector("main"),
  });
  view.contentEl.innerHTML =
    '<div class="markdown-preview-view"><div class="markdown-preview-sizer">本文</div></div>';
  const on = (name, fn) => (events[name] = fn);
  let pane;
  function createLeaf(position) {
    pane = {
      position,
      view: { getViewType: () => "empty" },
      async setViewState() {
        this.view = plugin.factory(this);
      },
    };
    return pane;
  }
  let hover;
  const opened = [];
  plugin.app = {
    workspace: {
      on,
      onLayoutReady: (fn) => fn(),
      getActiveFile: () => view.file,
      getActiveViewOfType: () => view,
      detachLeavesOfType() {
        pane?.view.contentEl.remove();
        pane = null;
      },
      getLeftLeaf: () => createLeaf("left"),
      getRightLeaf: () => createLeaf("right"),
      trigger: (event, data) => {
        if (event === "hover-link") hover = data;
      },
      getLeaf: (mode) =>
        mode === "tab" && plugin.settings.position !== "tab"
          ? { openFile: async (file) => opened.push(file.path) }
          : createLeaf(mode),
      revealLeaf: async () => {},
      getLeavesOfType: () => (pane ? [pane] : []),
    },
    vault: {
      on,
      cachedRead: async () => "プレビュー本文",
      getFiles: () => files,
      getAbstractFileByPath: (path) => files.find((f) => f.path === path),
    },
    metadataCache: {
      on,
      getFileCache: (file) =>
        "AD".includes(file.path) ? { tags: [{ tag: "#CFA" }] } : null,
      resolvedLinks: { A: { B: 1 } },
      unresolvedLinks: { A: { 未作成: 1 } },
    },
  };
  // Record routes as soon as the card is inserted, before passive effects run.
  let firstRoutes;
  const inserted = new window.MutationObserver(() => {
    firstRoutes ??= document.querySelector(".thex-routes")?.textContent;
  });
  inserted.observe(document.body, { childList: true, subtree: true });
  await plugin.onload();
  await wait(150);
  inserted.disconnect();
  assert.equal(firstRoutes, "A → B");
  const query = (sel) => document.querySelector(sel);
  assert.match(query(".thex-host").textContent, /Outgoing Link/);
  assert.match(query(".thex-host").textContent, /未作成/);
  assert.equal(query(".thex-card strong").textContent, "B");
  const shared = query(".thex-card.thex-shared");
  assert.equal(shared.querySelector("strong").textContent, "D");
  assert.equal(shared.querySelector(".thex-topics").textContent, "#CFA");
  assert.equal(shared.querySelector(".thex-routes"), null);
  const out = query(".thex-card.thex-out");
  assert.equal(out.querySelector(".thex-routes").textContent, "A → B");
  assert.doesNotMatch(out.textContent, /リンク経路/);
  // jsdom does not let !important override inline styles; check the hook only.
  assert.ok(query(".thex-has-footer > .markdown-preview-sizer"));
  assert.equal(commands.get("toggle").name, "関連ノートの表示切替");
  assert.equal(plugin.hoverOptions.defaultMod, false);
  const card = query(".thex-card");
  const mouse = (type) =>
    card.dispatchEvent(new window.MouseEvent(type, { bubbles: true }));
  mouse("mouseover");
  assert.equal(hover.linktext, "B");
  assert.equal(hover.event.ctrlKey, false);
  await wait(520);
  assert.match(query(".thex-hover-preview").textContent, /プレビュー本文/);
  mouse("mouseout");
  assert.equal(query(".thex-hover-preview"), null);
  query(".thex-card strong").click();
  assert.deepEqual(opened, ["B"]);
  query(".thex-card .thex-routes").dispatchEvent(
    new window.MouseEvent("click", { bubbles: true }),
  );
  assert.deepEqual(opened, ["B"]);
  for (const [theme, color] of [
    ["light", "white"],
    ["dark", "black"],
  ]) {
    document.body.className = "theme-" + theme;
    document.body.style.setProperty("--background-secondary", color);
    assert.match(
      window.getComputedStyle(query(".thex-card")).background,
      /var\(--background-secondary\)|white|black/,
    );
  }
  plugin.settings.language = "en";
  plugin.settings.layout = "list";
  plugin.saveData = async () => {};
  plugin.changed("language");
  await wait(150);
  assert.match(query(".thex-list").textContent, /Outgoing Link/);
  assert.equal(commands.get("toggle").name, "Toggle related notes");
  for (const pos of ["top", "left", "right", "tab", "bottom"]) {
    plugin.settings.position = pos;
    plugin.changed("position");
    await wait(140);
    const host = query(".thex-host");
    assert.equal(document.querySelectorAll(".thex-host").length, 1);
    assert.equal(!!query(".thex-has-footer"), pos === "bottom");
    if (pos === "top") assert.equal(host.nextSibling, view.contentEl);
    else if (pos === "bottom")
      assert.equal(host.previousSibling, query(".markdown-preview-sizer"));
    else assert.equal(host.parentElement.id, pos);
  }
  assert.equal(
    window.getComputedStyle(query(".thex-footer")).overflow,
    "visible",
  );
  view.getMode = () => "source";
  view.contentEl.innerHTML =
    '<div class="markdown-source-view"><div class="cm-scroller"><div class="cm-sizer"><div class="cm-content">本文</div></div></div></div>';
  await wait(150);
  assert.equal(query(".cm-sizer").lastElementChild, query(".thex-footer"));
  assert.equal(query(".cm-content").textContent, "本文");
  // jsdom does not let !important override inline styles; check the hook only.
  assert.ok(query(".thex-has-footer > .cm-content"));
  query(".thex-footer").remove();
  await wait(150);
  assert.equal(document.querySelectorAll(".cm-sizer > .thex-footer").length, 1);
  view.file = files[2];
  events["file-open"](view.file);
  assert.equal(query(".thex-card"), null);
  await wait(150);
  assert.match(query(".thex-host").textContent, /No related notes/);
  plugin.onunload();
  assert.equal(query(".thex-host"), null);
  assert.equal(query(".thex-has-footer"), null);
  window.close();
});
