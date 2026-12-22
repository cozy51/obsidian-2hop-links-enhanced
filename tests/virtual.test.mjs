import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";
const { Links } = require("../src/links.ts");
const { restore, saveSettings } = require("../src/settings/index.ts");

function file(path) {
  const name = path.split("/").pop();
  const extension = name.includes(".") ? name.split(".").pop() : "";
  return {
    path,
    extension,
    basename: extension ? name.slice(0, -extension.length - 1) : name,
    parent: { path: path.split("/").slice(0, -1).join("/") || "/" },
    stat: { mtime: 1, ctime: 1, size: 1 },
  };
}
function graph(...paths) {
  const g = new Links();
  for (const path of paths) g.update(file(path), null, restore());
  return g;
}
const kinds = (g, root, s) =>
  g
    .search(root, restore(s))
    .rows.map((r) => [r.file.path, [...r.kinds].join()]);

test("a link is virtual when either file cannot hold links", () => {
  const g = graph("a.md", "n.md", "図.canvas", "p.pdf");
  g.edges("a.md", ["n.md", "図.canvas", "p.pdf"]);
  assert(g.isVirtual("a.md", "p.pdf"));
  assert(g.isVirtual("p.pdf", "a.md"));
  assert(!g.isVirtual("a.md", "n.md"));
  assert(!g.isVirtual("a.md", "図.canvas"));
  assert.deepEqual(kinds(g, "p.pdf", { depth: 1 }), [["a.md", "back"]]);
  assert.equal(kinds(g, "a.md", { depth: 1 }).length, 3);
});

test("any format takes part in one to three hop routes", () => {
  const files = ["a.md", "b.pdf", "c.md", "d.xlsx"];
  const g = graph(...files);
  g.edges("a.md", ["b.pdf"]);
  g.edges("c.md", ["b.pdf", "d.xlsx"]);
  for (const depth of [1, 2, 3])
    assert.deepEqual(
      g.search("a.md", restore({ depth })).rows.map((r) => r.routes),
      files.slice(1, depth + 1).map((_, i) => [files.slice(0, i + 2)]),
    );
  assert.deepEqual(kinds(g, "d.xlsx", { depth: 3 }), [
    ["c.md", "back"],
    ["b.pdf", "via"],
    ["a.md", "via"],
  ]);
  const titles = g.search("a.md", restore()).rows.map((r) => r.title);
  assert.deepEqual(titles, ["b.pdf", "c"]);
});

test("display settings select normal and virtual links", () => {
  const g = graph("a.md", "n.md", "v.pdf", "far.md");
  g.edges("a.md", ["n.md", "v.pdf"]);
  g.edges("far.md", ["v.pdf"]);
  const shown = (s) => kinds(g, "a.md", s).map(([path]) => path);
  assert.deepEqual(shown({}), ["n.md", "v.pdf", "far.md"]);
  assert.deepEqual(shown({ scope: "normalOnly" }), ["n.md"]);
  assert.deepEqual(shown({ scope: "virtualOnly" }), ["v.pdf", "far.md"]);
  assert.deepEqual(shown({ showVirtual: false }), ["n.md"]);
  // With the feature off, all of them are plain links again.
  assert.equal(shown({ virtual: false, scope: "virtualOnly" }).length, 3);
  assert.deepEqual(shown({ excludePaths: "v.pdf" }), ["n.md"]);
  assert.deepEqual(shown({ name: ".pdf" }), ["v.pdf"]);
});

test("links registered in v1.1 are saved back untouched", async () => {
  const legacyLinks = { version: 1, links: [{ source: "a", target: "b" }] };
  const save = async (extra) => {
    let data;
    await saveSettings({
      settings: restore(),
      ...extra,
      saveData: async (d) => (data = d),
    });
    return data;
  };
  assert.deepEqual((await save({ legacyLinks })).virtualLinks, legacyLinks);
  assert(!("virtualLinks" in (await save({}))));
});
