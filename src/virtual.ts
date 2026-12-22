export const DATA_VERSION = 1;
export type VirtualLink = {
  id: string;
  source: string;
  target: string;
  /** ISO 8601 */
  created: string;
};
type Index = Map<string, Map<string, VirtualLink>>;
export type VirtualData = { version: number; links: unknown[] };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isPath = (v: unknown): v is string =>
  typeof v === "string" &&
  !v.includes("\0") &&
  v.split("/").every((part) => part && part !== "." && part !== "..");
/** Links array of a supported document, or null when it cannot be read. */
function entries(data: unknown): unknown[] | null {
  return isObject(data) &&
    data.version === DATA_VERSION &&
    Array.isArray(data.links)
    ? data.links
    : null;
}

/**
 * Directed links kept in plugin data. Each link is persisted once; forward and
 * reverse are only in-memory indexes over the same objects.
 */
export class VirtualLinks {
  readonly forward: Index = new Map();
  readonly reverse: Index = new Map();
  private ids = new Set<string>();
  private raw: unknown;
  private rejected: unknown[] = [];
  /** Data from a newer or damaged format: never edited, saved back as is. */
  locked = false;

  get size() {
    return this.ids.size;
  }
  get(source: string, target: string) {
    return this.forward.get(source)?.get(target);
  }
  *all() {
    for (const links of this.forward.values()) yield* links.values();
  }
  load(data: unknown) {
    this.forward.clear();
    this.reverse.clear();
    this.ids.clear();
    this.rejected = [];
    this.raw = data;
    const list = data == null ? [] : entries(data);
    this.locked = !list;
    if (list) this.rejected = this.insert(list).invalid;
  }
  toJSON(): unknown {
    return this.locked
      ? this.raw
      : { version: DATA_VERSION, links: [...this.all(), ...this.rejected] };
  }
  add(source: string, target: string) {
    return !this.locked && this.insert([{ source, target }]).added === 1;
  }
  remove(source: string, target: string) {
    const link = this.get(source, target);
    if (this.locked || !link) return false;
    this.drop(link);
    return true;
  }
  /** Moves a file, or everything below a folder. Nothing is ever discarded
   * except exact duplicates; a would-be self link keeps its old path. */
  rename(old: string, next: string, folder = false) {
    const result = { changed: 0, skipped: 0 };
    if (this.locked || old === next) return result;
    const inside = (path: string) => folder && path.startsWith(old + "/");
    const move = (path: string) =>
      path === old || inside(path) ? next + path.slice(old.length) : path;
    const affected = new Set<VirtualLink>();
    for (const index of [this.forward, this.reverse])
      for (const path of folder ? [...index.keys()].filter(inside) : [old])
        for (const link of index.get(path)?.values() ?? []) affected.add(link);
    for (const link of affected) this.drop(link);
    for (const link of affected) {
      const source = move(link.source),
        target = move(link.target);
      if (source === target) {
        this.put(link);
        result.skipped++;
      } else {
        if (!this.get(source, target)) this.put({ ...link, source, target });
        result.changed++;
      }
    }
    return result;
  }
  broken(exists: (path: string) => boolean) {
    return [...this.all()].filter(
      (link) => !exists(link.source) || !exists(link.target),
    );
  }
  export() {
    return JSON.stringify(
      {
        plugin: "2hop-links-enhanced",
        version: DATA_VERSION,
        exported: new Date().toISOString(),
        links: [...this.all()],
      },
      null,
      2,
    );
  }
  /** Adds links from an export or a data.json. Throws before any change when
   * the document as a whole is not usable. */
  import(json: string) {
    const data: unknown = JSON.parse(json.replace(/^\uFEFF/, ""));
    const list = entries(
      isObject(data) && "virtualLinks" in data ? data.virtualLinks : data,
    );
    if (this.locked || !list) throw Error("Unsupported virtual link data");
    const { added, duplicates, invalid } = this.insert(list);
    return { added, duplicates, invalid: invalid.length };
  }

  private insert(list: unknown[]) {
    const result = { added: 0, duplicates: 0, invalid: [] as unknown[] };
    for (const item of list) {
      if (
        !isObject(item) ||
        !isPath(item.source) ||
        !isPath(item.target) ||
        item.source === item.target
      ) {
        result.invalid.push(item);
        continue;
      }
      const { id, source, target, created } = item;
      if (this.get(source, target)) {
        result.duplicates++;
        continue;
      }
      this.put({
        id: typeof id === "string" && id && !this.ids.has(id) ? id : this.id(),
        source,
        target,
        created:
          typeof created === "string" && !isNaN(Date.parse(created))
            ? created
            : new Date().toISOString(),
      });
      result.added++;
    }
    return result;
  }
  private id() {
    let id;
    do
      id =
        Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    while (this.ids.has(id));
    return id;
  }
  private put(link: VirtualLink) {
    for (const [index, from, to] of [
      [this.forward, link.source, link.target],
      [this.reverse, link.target, link.source],
    ] as const) {
      if (!index.has(from)) index.set(from, new Map());
      index.get(from)!.set(to, link);
    }
    this.ids.add(link.id);
  }
  private drop(link: VirtualLink) {
    for (const [index, from, to] of [
      [this.forward, link.source, link.target],
      [this.reverse, link.target, link.source],
    ] as const) {
      const links = index.get(from);
      links?.delete(to);
      if (!links?.size) index.delete(from);
    }
    this.ids.delete(link.id);
  }
}
