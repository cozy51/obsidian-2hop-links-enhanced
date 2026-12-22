import type { CachedMetadata, TFile } from "obsidian";
import type { Settings } from "./settings";
import { shouldExcludePath } from "./utils";
import { displayName } from "./files";
import { VirtualLinks } from "./virtual";
export const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean);
type Kind = "out" | "back" | "via" | "shared";
export type Row = {
  file: TFile;
  title: string;
  folder: string;
  kinds: Set<Kind>;
  routes: string[][];
  shared: string[];
  hop: number;
  count: number;
};
const collator = new Intl.Collator("ja", {
  numeric: true,
  sensitivity: "base",
});
const contains = (a: string, b: string) =>
  a.toLowerCase().includes(b.toLowerCase());
function dateKey(time: number) {
  const d = new Date(time);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
type NodeInfo = {
  file: TFile;
  tags: string[];
  topics: Set<string>;
  title: string;
};
type Keys = Pick<ReadonlyMap<string, unknown>, "has" | "keys">;
/** Lazy union, so that a visit to a hub never copies all of its neighbours. */
class Union {
  constructor(
    private a?: Keys,
    private b?: Keys,
  ) {}
  has(path: string) {
    return !!(this.a?.has(path) || this.b?.has(path));
  }
  *[Symbol.iterator]() {
    if (this.a) yield* this.a.keys();
    if (this.b)
      for (const path of this.b.keys()) if (!this.a?.has(path)) yield path;
  }
}
/** Which kinds of links the settings allow to be shown and followed. */
export function layers(s: Settings) {
  const enabled = s.virtual && s.showVirtual;
  return {
    normal: !enabled || s.scope !== "virtualOnly",
    virtual: enabled && s.scope !== "normalOnly",
  };
}
export class Links {
  constructor(readonly virtual = new VirtualLinks()) {}
  nodes = new Map<string, NodeInfo>();
  forward = new Map<string, Set<string>>();
  reverse = new Map<string, Set<string>>();
  topics = new Map<string, Set<string>>();
  private replace(
    index: Map<string, Set<string>>,
    path: string,
    old: Set<string> | undefined,
    next: Set<string>,
  ) {
    for (const key of old ?? [])
      if (!next.has(key)) {
        const sources = index.get(key);
        sources?.delete(path);
        if (!sources?.size) index.delete(key);
      }
    for (const key of next) {
      if (!index.has(key)) index.set(key, new Set());
      index.get(key)!.add(path);
    }
  }
  edges(path: string, targets: Iterable<string>) {
    const next = new Set(targets);
    this.replace(this.reverse, path, this.forward.get(path), next);
    this.forward.set(path, next);
  }
  remove(path: string) {
    this.edges(path, []);
    this.forward.delete(path);
    this.replace(this.topics, path, this.nodes.get(path)?.topics, new Set());
    this.nodes.delete(path);
  }
  update(file: TFile, cache: CachedMetadata | null, s: Settings) {
    const tags = [...new Set(this.getTagsFromCache(cache, []))];
    const topics = new Set(tags.map((tag) => "#" + tag));
    const fm = cache?.frontmatter ?? {};
    for (const key of lines(s.keys)) {
      for (const value of [fm[key]].flat())
        if (value != null && typeof value !== "object" && String(value).trim())
          topics.add(key + " = " + value);
    }
    const title = String((s.property && fm[s.property]) || displayName(file));
    this.replace(
      this.topics,
      file.path,
      this.nodes.get(file.path)?.topics,
      topics,
    );
    this.nodes.set(file.path, { file, tags, topics, title });
  }
  /** Origin of the directed link, limited to what the settings show. */
  origin(source: string, target: string, s: Settings) {
    const use = layers(s);
    return {
      normal: use.normal && !!this.forward.get(source)?.has(target),
      virtual: use.virtual && !!this.virtual.get(source, target),
    };
  }
  search(root: string, s: Settings) {
    const use = layers(s);
    const rows = new Map<string, Row>(),
      queue = [[root]];
    const excluded = lines(s.excludePaths).flatMap((p) =>
      p.endsWith("/") ? [p] : [p, p + "/"],
    );
    const banned = lines(s.excludeTags).map((v) =>
      v.replace(/^#/, "").replace(/\/$/, ""),
    );
    const hidden = new Set(lines(s.hidden));
    let remaining = s.budget;
    const allowed = (path: string, node: NodeInfo) =>
      !shouldExcludePath(path, excluded) &&
      !node.tags.some((tag) => banned.includes(tag));
    function add(
      path: string,
      node: NodeInfo,
      kind: Kind,
      route?: string[],
      topic?: string,
    ) {
      const { file, title, tags } = node,
        folder = file.parent?.path ?? "/";
      if (
        hidden.has(path) ||
        !contains(displayName(file), s.name) ||
        !contains(folder, s.folder) ||
        (s.tag && !tags.some((tag) => contains(tag, s.tag.replace(/^#/, ""))))
      )
        return;
      if (s.since || s.until) {
        const date = dateKey(file.stat.mtime);
        if (date < s.since || (s.until && date > s.until)) return;
      }
      let row = rows.get(path);
      if (!row) {
        row = {
          file,
          title,
          folder,
          kinds: new Set(),
          routes: [],
          shared: [],
          hop: route ? route.length - 1 : 0,
          count: 0,
        };
        rows.set(path, row);
      }
      row.kinds.add(kind);
      if (route) {
        row.routes.push(route);
        row.count++;
      }
      if (topic) row.shared.push(topic);
    }
    // Breadth first, keeping distinct simple paths. Charge even rejected edges.
    outer: for (const route of queue) {
      const from = route[route.length - 1],
        out = new Union(
          use.normal ? this.forward.get(from) : undefined,
          use.virtual ? this.virtual.forward.get(from) : undefined,
        ),
        back = new Union(
          use.normal ? this.reverse.get(from) : undefined,
          use.virtual ? this.virtual.reverse.get(from) : undefined,
        );
      for (const neighbors of [out, back]) {
        for (const path of neighbors) {
          if (--remaining < 0) break outer;
          if ((neighbors === back && out.has(path)) || route.includes(path))
            continue;
          const node = this.nodes.get(path);
          if (!node || !allowed(path, node)) continue;
          const next = [...route, path];
          if (route.length < s.depth) queue.push(next);
          if (s.exact !== "all" && Number(s.exact) !== route.length) continue;
          if (route.length > 1) {
            if (s.via) add(path, node, "via", next);
          } else {
            const outgoing = s.out && out.has(path),
              incoming = s.back && back.has(path);
            if (outgoing) add(path, node, "out", next);
            if (incoming) add(path, node, "back", outgoing ? undefined : next);
          }
        }
      }
    }
    if (s.exact === "all" && use.normal && remaining > 0) {
      shared: for (const topic of this.nodes.get(root)?.topics ?? []) {
        if (topic.startsWith("#") && !s.tags) continue;
        for (const path of this.topics.get(topic) ?? []) {
          if (--remaining < 0) break shared;
          const node = this.nodes.get(path);
          if (path !== root && node && allowed(path, node))
            add(path, node, "shared", undefined, topic);
        }
      }
    }
    const results = [...rows.values()];
    function value(r: Row) {
      switch (s.sort) {
        case "mtime":
          return r.file.stat.mtime;
        case "ctime":
          return r.file.stat.ctime;
        case "count":
          return r.count;
        case "hop":
          return r.hop || Infinity;
        default:
          return 0;
      }
    }
    if (s.sort === "random") {
      for (let i = results.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [results[i], results[j]] = [results[j], results[i]];
      }
    } else
      results.sort(
        (a, b) =>
          (s.descending ? -1 : 1) *
          (value(a) - value(b) ||
            collator.compare(a.file.basename, b.file.basename) ||
            collator.compare(a.file.path, b.file.path)),
      );
    return {
      rows: results.slice(0, s.limit),
      total: results.length,
      truncated: remaining < 0,
    };
  }
  getTagsFromCache(
    cache: CachedMetadata | null | undefined,
    excludeTags: string[],
  ): string[] {
    let tags: string[] = [];
    if (cache) {
      if (cache.tags) {
        cache.tags.forEach((it) => {
          const tagHierarchy = it.tag.replace("#", "").split("/");
          for (let i = 0; i < tagHierarchy.length; i++) {
            tags.push(tagHierarchy.slice(0, i + 1).join("/"));
          }
        });
      }

      if (cache.frontmatter?.tags) {
        if (Array.isArray(cache.frontmatter.tags)) {
          cache.frontmatter.tags.forEach((tag) => {
            if (typeof tag === "string") {
              const tagHierarchy = tag.split("/");
              for (let i = 0; i < tagHierarchy.length; i++) {
                tags.push(tagHierarchy.slice(0, i + 1).join("/"));
              }
            }
          });
        } else if (typeof cache.frontmatter.tags === "string") {
          cache.frontmatter.tags
            .split(",")
            .map((tag) => tag.trim())
            .forEach((tag) => {
              const tagHierarchy = tag.split("/");
              for (let i = 0; i < tagHierarchy.length; i++) {
                tags.push(tagHierarchy.slice(0, i + 1).join("/"));
              }
            });
        }
      }
    }

    return tags.filter((tag) => {
      for (const excludeTag of excludeTags) {
        if (
          excludeTag.endsWith("/") &&
          (tag === excludeTag.slice(0, -1) || tag.startsWith(excludeTag))
        ) {
          return false;
        }
        if (!excludeTag.endsWith("/") && tag === excludeTag) {
          return false;
        }
      }
      return true;
    });
  }
}
