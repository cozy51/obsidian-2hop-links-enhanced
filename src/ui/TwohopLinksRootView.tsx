import React from "react";
import type { TFile } from "obsidian";
import type Enhanced from "../main";
import { colors, ranges } from "../settings";
import { layers } from "../links";
import type { Row } from "../links";
import { displayName } from "../files";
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
  const style: Record<string, string> = {};
  for (const key of [...Object.keys(colors), ...Object.keys(ranges)]) {
    const value = s[key as keyof typeof s];
    if (value !== "")
      style["--thex-" + key] =
        typeof value === "number" ? value + "px" : String(value);
  }
  const missing =
    s.missing &&
    layers(s).normal &&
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
      </header>
      {truncated && <small>{t("truncated")}</small>}
      {!rows.length && !missing.length && <p>{t("empty")}</p>}
      {[...groups].map(([label, items]) => {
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
            </summary>
            {grid}
          </details>
        ) : (
          grid
        );
      })}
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
