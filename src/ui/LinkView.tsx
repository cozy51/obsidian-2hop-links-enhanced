import React, { useEffect, useRef, useState } from "react";
import { Menu, Modal, Notice, TFile, Platform } from "obsidian";
import { VIEW } from "./SeparatePaneView";
import type Enhanced from "../main";
import type { Row } from "../links";
import { readPreview, thumbnail } from "../preview";

export function open(
  p: Enhanced,
  file: TFile,
  mode: "open" | "split" | "newTab" | "window" = "open",
) {
  const w = p.app.workspace;
  const leaf =
    mode === "open" && p.source && p.source.view.getViewType() === "markdown"
      ? p.source
      : w.getLeaf(mode === "open" ? false : mode === "newTab" ? "tab" : mode);
  leaf
    .openFile(file)
    .then(() => w.revealLeaf(leaf))
    .catch(p.error);
}
function routes(p: Enhanced, row: Row, el: HTMLElement) {
  el.empty();
  for (const route of row.routes) {
    const line = el.createDiv();
    route.forEach((path, i) => {
      if (i) line.appendText(" → ");
      const node = p.links.nodes.get(path);
      if (node)
        line.createEl("button", {
          text: node.title,
          attr: { title: path },
        }).onclick = () => open(p, node.file);
    });
  }
  if (row.shared.length) el.createDiv({ text: row.shared.join(" · ") });
}
export default function LinkView({
  plugin: p,
  row,
  revision,
}: {
  plugin: Enhanced;
  row: Row;
  revision: number;
}) {
  const s = p.settings,
    t = p.t,
    f = row.file;
  const hoverParent = useRef({ hoverPopover: null });
  const ref = useRef<HTMLElement>(null),
    details = useRef<HTMLDivElement>(null);
  const [visible, show] = useState(false),
    [body, setBody] = useState("");
  const [expanded, expand] = useState(false);
  useEffect(() => {
    if (visible || (!s.preview && !s.image)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          show(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [visible, s.preview, s.image]);
  useEffect(() => {
    let current = true;
    if (visible && s.preview)
      readPreview(p.app, f, s.length)
        .then((text) => {
          if (current) setBody(text);
        })
        .catch(() => {
          if (current) setBody(t("error"));
        });
    return () => {
      current = false;
    };
  }, [visible, s.preview, s.length, f, f.stat.mtime]);
  useEffect(() => {
    if (expanded && details.current) routes(p, row, details.current);
  }, [revision, expanded]);
  const image = visible && s.image && thumbnail(p.app, f);
  function menu(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const menu = new Menu();
    function item(label: string, action: () => void) {
      menu.addItem((i) => i.setTitle(t(label)).onClick(action));
    }
    for (const mode of ["open", "newTab", "split"] as const)
      item(mode, () => open(p, f, mode));
    if (Platform.isDesktopApp) item("window", () => open(p, f, "window"));
    const copy = (text: string) =>
      navigator.clipboard
        .writeText(text)
        .then(() => {
          new Notice(t("saved"));
        })
        .catch(p.error);
    item("copy", () =>
      copy(p.app.fileManager.generateMarkdownLink(f, p.file?.path ?? "")),
    );
    item("file", () => copy(f.path));
    item("paths", () => {
      const m = new Modal(p.app);
      m.setTitle(t("paths"));
      routes(p, row, m.contentEl);
      m.open();
    });
    item("hide", () => {
      s.hidden = [s.hidden, f.path].filter(Boolean).join("\n");
      p.changed("hidden");
    });
    menu.showAtMouseEvent(e.nativeEvent);
  }
  const kinds = [...row.kinds];
  return (
    <article
      ref={ref}
      className={"thex-card thex-" + kinds[0]}
      tabIndex={0}
      aria-label={row.title}
      title={f.path}
      onMouseEnter={(e) =>
        p.app.workspace.trigger("hover-link", {
          event: e.nativeEvent,
          source: VIEW,
          hoverParent: hoverParent.current,
          targetEl: e.currentTarget,
          linktext: f.path,
          sourcePath: p.file?.path ?? "",
        })
      }
      onContextMenu={menu}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === "Enter") open(p, f);
      }}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("button,details"))
          open(p, f, e.metaKey || e.ctrlKey ? "newTab" : "open");
      }}
    >
      <div className="thex-line">
        {s.title && <strong>{row.title}</strong>}
        <button aria-label={t("more")} title={t("more")} onClick={menu}>
          •••
        </button>
      </div>
      <div className="thex-line">
        {s.kind &&
          kinds.map((k) => (
            <span key={k} className={"thex-label thex-" + k}>
              {t(k)}
            </span>
          ))}
        {s.hop && row.hop > 0 && (
          <span className="thex-badge">
            {row.hop} {t("hop")}
          </span>
        )}
      </div>
      {image && <img loading="lazy" src={image} alt="" />}
      {s.preview && body && <p>{body}</p>}
      {s.mtime && (
        <time>{new Date(f.stat.mtime).toLocaleString(s.language)}</time>
      )}
      {s.paths && (
        <details onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>
            {t("paths")} ({row.count + row.shared.length})
          </summary>
          <div ref={details} />
        </details>
      )}
    </article>
  );
}
