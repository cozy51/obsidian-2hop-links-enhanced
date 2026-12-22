import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";
const { Links } = require("../src/links.ts");
const { VirtualLinks } = require("../src/virtual.ts");
const { restore, saveSettings } = require("../src/settings/index.ts");
const { fileIcon } = require("../src/files.ts");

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
const pairs = (v) => [...v.all()].map((l) => l.source + ">" + l.target).sort();

test("one record yields both directions; add and remove are immediate", () => {
  const g = graph("予定.pdf", "要領.md", "評価.xlsx");
  const v = g.virtual;
  assert(v.add("予定.pdf", "要領.md"));
  assert.deepEqual(kinds(g, "予定.pdf"), [["要領.md", "out"]]);
  assert.deepEqual(kinds(g, "要領.md"), [["予定.pdf", "back"]]);
  assert.equal(v.toJSON().links.length, 1);
  assert.deepEqual(Object.keys(v.toJSON().links[0]).sort(), [
    "created",
    "id",
    "source",
    "target",
  ]);
  assert(!v.add("予定.pdf", "要領.md"), "duplicate");
  assert(!v.add("予定.pdf", "予定.pdf"), "self");
  assert(v.add("要領.md", "予定.pdf"), "the opposite direction is separate");
  assert(v.remove("予定.pdf", "要領.md"));
  assert(!v.remove("予定.pdf", "要領.md"));
  assert.deepEqual(kinds(g, "予定.pdf"), [["要領.md", "back"]]);
});

test("mixed normal and virtual routes across formats, one to three hops", () => {
  const files = ["a.md", "b.pdf", "c.xlsx", "d.docx"];
  const g = graph(...files);
  g.edges("a.md", ["b.pdf"]);
  g.virtual.add("b.pdf", "c.xlsx");
  g.virtual.add("c.xlsx", "d.docx");
  for (const depth of [1, 2, 3]) {
    const { rows } = g.search("a.md", restore({ depth }));
    assert.deepEqual(
      rows.map((r) => r.routes),
      files.slice(1, depth + 1).map((_, i) => [files.slice(0, i + 2)]),
    );
  }
  // From a non-Markdown root, against the direction of the links.
  assert.deepEqual(kinds(g, "d.docx", { depth: 3 }), [
    ["c.xlsx", "back"],
    ["b.pdf", "via"],
    ["a.md", "via"],
  ]);
  assert.equal(g.search("d.docx", restore()).rows[0].title, "c.xlsx");
});

test("a link that is both normal and virtual counts once", () => {
  const g = graph("a.md", "b.pdf", "c.md");
  g.edges("a.md", ["b.pdf"]);
  g.virtual.add("a.md", "b.pdf");
  g.virtual.add("b.pdf", "c.md");
  const { rows } = g.search("a.md", restore());
  assert.deepEqual(
    rows.map((r) => [r.file.path, r.count]),
    [
      ["b.pdf", 1],
      ["c.md", 1],
    ],
  );
  const s = restore();
  assert.deepEqual(g.origin("a.md", "b.pdf", s), {
    normal: true,
    virtual: true,
  });
  g.virtual.remove("a.md", "b.pdf");
  assert.deepEqual(g.origin("a.md", "b.pdf", s), {
    normal: true,
    virtual: false,
  });
  assert.equal(g.search("a.md", s).rows.length, 2);
});

test("virtual cycles terminate and keep simple routes", () => {
  const g = graph("a.pdf", "b.pdf", "c.pdf");
  g.virtual.add("a.pdf", "b.pdf");
  g.virtual.add("b.pdf", "c.pdf");
  g.virtual.add("c.pdf", "a.pdf");
  const { rows, truncated } = g.search("a.pdf", restore({ depth: 3 }));
  assert.equal(rows.length, 2);
  assert(!truncated);
  for (const r of rows)
    for (const route of r.routes)
      assert.equal(new Set(route).size, route.length);
});

test("display settings select the layers", () => {
  const g = graph("a.md", "n.md", "v.pdf");
  g.edges("a.md", ["n.md"]);
  g.virtual.add("a.md", "v.pdf");
  const shown = (s) => kinds(g, "a.md", s).map(([path]) => path);
  assert.deepEqual(shown({}), ["n.md", "v.pdf"]);
  assert.deepEqual(shown({ scope: "normalOnly" }), ["n.md"]);
  assert.deepEqual(shown({ scope: "virtualOnly" }), ["v.pdf"]);
  assert.deepEqual(shown({ showVirtual: false }), ["n.md"]);
  assert.deepEqual(shown({ virtual: false, scope: "virtualOnly" }), ["n.md"]);
  assert.deepEqual(shown({ excludePaths: "v.pdf" }), ["n.md"]);
  assert.deepEqual(shown({ name: ".pdf" }), ["v.pdf"]);
});

test("file and folder rename or move", () => {
  const v = new VirtualLinks();
  v.add("旧/a.pdf", "旧/sub/b.xlsx");
  v.add("旧/a.pdf", "旧い/c.md");
  v.add("d.md", "旧/a.pdf");
  const { id, created } = v.get("d.md", "旧/a.pdf");
  v.rename("旧/a.pdf", "旧/z.pdf");
  assert.deepEqual(pairs(v), [
    "d.md>旧/z.pdf",
    "旧/z.pdf>旧/sub/b.xlsx",
    "旧/z.pdf>旧い/c.md",
  ]);
  assert.equal(v.rename("旧", "x/新", true).changed, 3);
  // Obsidian also reports every child; those events must be harmless.
  assert.equal(v.rename("旧/z.pdf", "x/新/z.pdf").changed, 0);
  assert.deepEqual(pairs(v), [
    "d.md>x/新/z.pdf",
    "x/新/z.pdf>x/新/sub/b.xlsx",
    "x/新/z.pdf>旧い/c.md",
  ]);
  const moved = v.get("d.md", "x/新/z.pdf");
  assert.deepEqual([moved.id, moved.created], [id, created]);
  assert.equal(v.reverse.get("x/新/z.pdf").size, 1);
  assert(!v.forward.has("旧/a.pdf"));
});

test("broken links are kept, recover, and can be relinked safely", () => {
  const g = graph("a.md", "b.pdf");
  const v = g.virtual;
  const vault = new Set(["a.md", "b.pdf"]);
  const broken = () => v.broken((p) => vault.has(p)).length;
  v.add("a.md", "b.pdf");
  vault.delete("b.pdf");
  g.remove("b.pdf");
  assert.equal(broken(), 1);
  assert.equal(g.search("a.md", restore()).rows.length, 0);
  assert.equal(v.size, 1);
  vault.add("b.pdf");
  g.update(file("b.pdf"), null, restore());
  assert.equal(broken(), 0);
  assert.equal(g.search("a.md", restore()).rows.length, 1);
  // Relinking to the other endpoint would be a self link: leave it alone.
  assert.deepEqual(v.rename("b.pdf", "a.md"), { changed: 0, skipped: 1 });
  assert.deepEqual(pairs(v), ["a.md>b.pdf"]);
  v.add("a.md", "c.pdf");
  v.rename("b.pdf", "c.pdf");
  assert.deepEqual(pairs(v), ["a.md>c.pdf"]);
  assert.equal(v.size, 1);
});

test("persistence next to the settings, old data and unknown formats", async () => {
  const virtual = new VirtualLinks();
  virtual.add("a.pdf", "b.md");
  let data;
  const save = async (v) =>
    saveSettings({
      settings: restore({ depth: 3 }),
      virtual: v,
      saveData: async (d) => (data = JSON.parse(JSON.stringify(d))),
    });
  await save(virtual);
  assert.equal(data.depth, 3);
  assert.equal(data.virtualLinks.version, 1);
  const again = new VirtualLinks();
  again.load(data.virtualLinks);
  assert.deepEqual([...again.all()], [...virtual.all()]);
  again.load(undefined); // data.json of v1.0.x
  assert.equal(again.size, 0);
  assert(!again.locked);
  // A single damaged entry neither blocks the others nor gets lost.
  const damaged = { version: 1, links: [...virtual.all(), { source: "x" }] };
  again.load(damaged);
  assert.equal(again.size, 1);
  assert.deepEqual(again.toJSON(), damaged);
  const future = { version: 2, links: { any: "thing" } };
  again.load(future);
  assert(again.locked);
  assert(!again.add("a.pdf", "b.md"));
  await save(again);
  assert.deepEqual(data.virtualLinks, future);
});

test("JSON export and import: validation, duplicates and merging", () => {
  const from = new VirtualLinks(),
    to = new VirtualLinks();
  from.add("a.pdf", "b.md");
  from.add("b.md", "c.xlsx");
  to.add("a.pdf", "b.md");
  to.add("z.md", "a.pdf");
  const kept = { ...to.get("a.pdf", "b.md") };
  const json = from.export();
  assert.deepEqual(to.import(json), { added: 1, duplicates: 1, invalid: 0 });
  assert.equal(to.size, 3);
  assert.deepEqual(to.get("a.pdf", "b.md"), kept);
  assert.deepEqual(to.get("b.md", "c.xlsx"), from.get("b.md", "c.xlsx"));
  const id = kept.id;
  const result = to.import(
    JSON.stringify({
      version: 1,
      links: [
        { id, source: "p.pdf", target: "q.pdf", created: "?" },
        { source: "same", target: "same" },
        { source: "../outside.md", target: "a.md" },
        { source: "/abs.md", target: "a.md" },
        { source: 1, target: "a.md" },
        null,
      ],
    }),
  );
  assert.deepEqual(result, { added: 1, duplicates: 0, invalid: 5 });
  assert.notEqual(to.get("p.pdf", "q.pdf").id, id);
  assert(!isNaN(Date.parse(to.get("p.pdf", "q.pdf").created)));
  const before = pairs(to);
  for (const bad of ["{", "[]", "null", '{"version":2,"links":[]}', "{}"])
    assert.throws(() => to.import(bad));
  assert.deepEqual(pairs(to), before);
  // A data.json is accepted too.
  const other = new VirtualLinks();
  other.import(JSON.stringify({ depth: 2, virtualLinks: to.toJSON() }));
  assert.deepEqual(pairs(other), before);
});

test("50k virtual links: edits and traversal stay local", () => {
  const g = new Links(),
    s = restore({ budget: 500, limit: 15 });
  for (let i = 0; i < 50000; i++) {
    g.update(file(i + ".pdf"), null, s);
    g.virtual.add("hub.pdf", i + ".pdf");
  }
  const start = performance.now();
  for (let i = 0; i < 1000; i++) {
    g.virtual.remove("hub.pdf", i + ".pdf");
    g.virtual.add("hub.pdf", i + ".pdf");
    g.virtual.rename(i + ".pdf", "x" + i + ".pdf");
  }
  const r = g.search("hub.pdf", s);
  assert(performance.now() - start < 1000);
  assert.equal(r.total, 500);
  assert(r.truncated);
});

test("icons by format", () => {
  assert.deepEqual(
    ["a.md", "a.PDF", "a.xlsm", "a.docx", "a.ppt", "a.png", "a.mp4"].map((p) =>
      fileIcon(file(p)),
    ),
    [
      "file-text",
      "book-open",
      "table",
      "file-type",
      "presentation",
      "image",
      "film",
    ],
  );
  assert.equal(fileIcon(file("a.step")), "file");
  assert.equal(fileIcon(file("LICENSE")), "file");
});
