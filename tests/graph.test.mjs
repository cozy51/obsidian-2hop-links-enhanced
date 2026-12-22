import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";
const { Links } = require("../src/links.ts");
const { restore, saveSettings } = require("../src/settings/index.ts");
const { translator } = require("../src/i18n.ts");
const { thumbnail, readPreview } = require("../src/preview.ts");
function file(path, i = 1) {
  return {
    path,
    extension: "md",
    basename: path.split("/").pop().replace(/\.md$/, ""),
    parent: { path: path.split("/").slice(0, -1).join("/") || "/" },
    stat: { mtime: new Date(2025, 0, i).getTime(), ctime: i, size: 123 },
  };
}
function graph() {
  const g = new Links();
  for (const path of "ABCDE") g.update(file(path), null, restore());
  g.edges("A", ["B", "B", "C", "missing", "A"]);
  g.edges("B", ["A", "D"]);
  g.edges("D", ["C", "E"]);
  return g;
}
test("Japanese defaults, English, persisted settings and range checks", async () => {
  const s = restore();
  assert.equal(translator(s.language)("out"), "Outgoing Link");
  assert.equal(translator("en")("back"), "Back Link");
  assert.equal(s.depth, 2);
  let data;
  await saveSettings({
    settings: { ...s, depth: 3, name: "昇降", autoWidth: false },
    saveData: async (v) => (data = JSON.stringify(v)),
  });
  assert.deepEqual(restore(JSON.parse(data)), {
    ...s,
    depth: 3,
    name: "昇降",
    autoWidth: false,
  });
  assert.equal(restore({ depth: 9 }).depth, 2);
});
test("cycles, reciprocal edges, missing notes, paths and depth", () => {
  const g = graph();
  for (const depth of [1, 2, 3]) {
    const { rows } = g.search("A", restore({ depth }));
    assert.equal(rows.length, depth + 1);
    assert.deepEqual(
      [...rows[0].kinds],
      depth === 3 ? ["out", "back", "via"] : ["out", "back"],
    );
    for (const r of rows)
      for (const path of r.routes)
        assert.equal(new Set(path).size, path.length);
  }
  assert.deepEqual(g.search("A", restore({ exact: "2" })).rows[0].routes, [
    ["A", "B", "D"],
    ["A", "C", "D"],
  ]);
  assert.equal(
    g.search("A", restore({ out: false, via: false })).rows[0].file.path,
    "B",
  );
  assert.equal(
    g.search("C", restore({ out: false, via: false })).rows.length,
    2,
  );
});
test("metadata changes, rename and folder move after cache resolution", () => {
  const g = graph();
  for (const [old, next] of [
    ["B", "X"],
    ["X", "new/X"],
  ]) {
    g.remove(old);
    g.update(file(next), null, restore());
    g.edges("A", [next]);
    g.edges(next, ["D"]);
    assert.deepEqual(
      g.search("A", restore()).rows.map((r) => r.file.path),
      [next, "D"],
    );
    assert(!g.reverse.get("D").has(old));
  }
});
test("tag hierarchy, common properties, title, exclusions and sorting", () => {
  const g = new Links(),
    s = restore({ keys: "project", property: "label", sort: "name" });
  const paths = ["A", "資料/部品10", "資料/部品2", "Z"];
  paths.forEach((path, i) =>
    g.update(
      file(path, i + 1),
      { frontmatter: { tags: ["機械/" + i], project: "X", label: "図" + i } },
      s,
    ),
  );
  g.edges("A", paths.slice(1, 3));
  const rows = (opts) => g.search("A", { ...s, ...opts }).rows;
  assert.equal(rows({ folder: "資料" })[0].title, "図2");
  assert.equal(rows({ folder: "資料", descending: true })[0].title, "図1");
  assert.equal(
    rows({
      tag: "機械/2",
      name: "部品",
      since: "2025-01-03",
      until: "2025-01-03",
    }).length,
    1,
  );
  assert.equal(rows({ excludePaths: "資料" })[0].shared.length, 2);
  assert.equal(rows({ excludeTags: "#機械" }).length, 0);
  for (const sort of ["mtime", "ctime"])
    assert.equal(rows({ sort, descending: true })[0].title, "図3");
  assert.equal(rows({ sort: "count" })[0].title, "図3");
});
test("50k notes: traversal and display caps", () => {
  const g = new Links(),
    s = restore({ budget: 500, limit: 15 });
  for (let i = 0; i < 50000; i++) g.update(file(String(i)), null, s);
  g.edges("root", g.nodes.keys());
  const r = g.search("root", s);
  assert.equal(r.total, 500);
  assert.equal(r.rows.length, 15);
  assert(r.truncated);
});
test("preview strips frontmatter and permits only local thumbnails", async () => {
  const app = {
    vault: {
      cachedRead: async () => "---\nkey: secret\n---\n本文です",
      getResourcePath: (f) => "local/" + f.path,
    },
    metadataCache: {
      getFileCache: () => ({
        embeds: [{ link: "https://example.org/a.png" }, { link: "photo.png" }],
      }),
      getFirstLinkpathDest: (path) => {
        assert.equal(path, "photo.png");
        return { path, extension: "png" };
      },
    },
  };
  assert.equal(thumbnail(app, file("A")), "local/photo.png");
  assert.equal(await readPreview(app, file("A"), 2), "本文");
});
