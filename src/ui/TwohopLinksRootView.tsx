import React from "react";
import type { TFile } from "obsidian";
import type Enhanced from "../main";
import { colors, ranges } from "../settings";
import { layers } from "../links";
import type { Row } from "../links";
import { displayName } from "../files";
import { BrokenLinks } from "./LinkModals";
import LinkView from "./LinkView";

export default function Root({
  plugin: p,
  file,
  revision,
}: {
  plugin: Enhanced;
  file: TFile;
  revision: number;
}) {
  const s = p.settings,
    t = p.t;
  const { rows, total, truncated } = p.links.search(file.path, s);
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const label =
      s.group === "kind"
        ? t([...row.kinds][0])
        : s.group === "folder"
          ? row.folder === "/"
            ? t("root")
            : row.folder
          : s.group === "hop"
            ? row.hop
              ? row.hop + " " + t("hop")
              : t("shared")
            : "";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(row);
  }
  const use = layers(s);
  // The headings carry the add buttons, so keep them even without results.
  const headed = (["out", "back"] as const).filter(
    (k) => s.virtual && s.group === "kind" && s[k],
  );
  const sections = [...groups];
  for (const k of headed)
    if (!groups.has(t(k))) {
      // "out" goes first, "back" right after it (or first when "out" is off).
      const out = sections.findIndex(([label]) => label === t("out"));
      sections.splice(k === "back" ? out + 1 : 0, 0, [t(k), []]);
    }
  const adder = (k: "out" | "back", text = "") => (
    <button
      key={k}
      className="thex-add"
      aria-label={t(k === "out" ? "addOut" : "addBack")}
      title={t(k === "out" ? "addOut" : "addBack")}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        p.pickLinks(k, file);
      }}
    >
      ＋{text}
    </button>
  );
  const broken = use.virtual
    ? [
        ...(s.out ? (p.virtual.forward.get(file.path)?.keys() ?? []) : []),
        ...(s.back ? (p.virtual.reverse.get(file.path)?.keys() ?? []) : []),
      ].filter((path) => !p.exists(path))
    : [];
  const style: Record<string, string> = {};
  for (const key of [...Object.keys(colors), ...Object.keys(ranges)]) {
    const value = s[key as keyof typeof s];
    if (value !== "")
      style["--thex-" + key] =
        typeof value === "number" ? value + "px" : String(value);
  }
  const missing =
    s.missing &&
    use.normal &&
    s.exact === "all" &&
    !s.tag &&
    !s.folder &&
    !s.since &&
    !s.until
      ? Object.keys(p.app.metadataCache.unresolvedLinks[file.path] ?? {})
          .filter((name) => name.toLowerCase().includes(s.name.toLowerCase()))
          .slice(0, s.limit - rows.length)
      : [];
  return (
    <div
      style={style}
      className={
        "thex-root thex-" +
        s.layout +
        (s.autoWidth ? "" : " thex-fixed-width") +
        (s.autoHeight ? "" : " thex-fixed-height")
      }
    >
      <header>
        {t("related")} · {displayName(file)}　{rows.length}/{total}
        {s.virtual &&
          (["out", "back"] as const)
            .filter((k) => !headed.includes(k))
            .map((k) => adder(k, " " + t(k)))}
      </header>
      {truncated && <small>{t("truncated")}</small>}
      {!rows.length && !missing.length && !broken.length && <p>{t("empty")}</p>}
      {sections.map(([label, items]) => {
        const grid = (
          <div className="thex-grid" key="grid">
            {items.map((row) => (
              <LinkView
                plugin={p}
                root={file}
                key={row.file.path}
                row={row}
                revision={revision}
              />
            ))}
          </div>
        );
        return label ? (
          <details key={label} open>
            <summary>
              {label} ({items.length})
              {headed.filter((k) => t(k) === label).map((k) => adder(k))}
            </summary>
            {items.length > 0 && grid}
          </details>
        ) : (
          grid
        );
      })}
      {!!broken.length && (
        <details open className="thex-broken">
          <summary>
            {t("broken")} ({broken.length})
          </summary>
          {[...new Set(broken)].map((path) => (
            <button
              key={path}
              title={t("brokenManage")}
              onClick={() => p.show(new BrokenLinks(p))}
            >
              {path}
            </button>
          ))}
        </details>
      )}
      {!!missing.length && (
        <details>
          <summary>
            {t("missing")} ({missing.length})
          </summary>
          {missing.map((name) => (
            <button
              key={name}
              onClick={() => {
                if (window.confirm(t("create") + " " + name))
                  p.app.workspace
                    .openLinkText(name, file.path, "tab")
                    .catch(p.error);
              }}
            >
              {name}
            </button>
          ))}
        </details>
      )}
    </div>
  );
}
