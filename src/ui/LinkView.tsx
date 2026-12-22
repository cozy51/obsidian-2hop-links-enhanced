import React, { useEffect, useRef, useState } from "react";
import { Menu, Modal, Notice, TFile, Platform } from "obsidian";
import { VIEW } from "./SeparatePaneView";
import type Enhanced from "../main";
import type { Row } from "../links";
import { readPreview, thumbnail } from "../preview";

export function open(
  p: Enhanced,
  file: TFile,
  mode: "open" | "split" | "newTab" | "window" = "newTab",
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
  const doc = el.ownerDocument;
  el.replaceChildren();
  for (const route of row.routes) {
    const line = doc.createElement("div");
    el.append(line);
    route.forEach((path, i) => {
      const node = p.links.nodes.get(path);
      if (!node) return;
      if (i) line.append(" → ");
      const button = doc.createElement("button");
      button.textContent = node.title;
      button.title = path;
      button.onclick = () => open(p, node.file);
      line.append(button);
    });
  }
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
  const cancelPreview = useRef(() => {});
  useEffect(() => () => cancelPreview.current(), [f]);
  function preview(e: React.MouseEvent<HTMLElement>) {
    if (
      (e.target as HTMLElement).closest(".thex-card button, .thex-card details")
    )
      return;
    cancelPreview.current();
    const target = e.currentTarget;
    const doc = target.ownerDocument;
    const win = doc.defaultView;
    const x = e.clientX,
      y = e.clientY;
    p.app.workspace.trigger("hover-link", {
      event: e.nativeEvent,
      source: VIEW,
      hoverParent: hoverParent.current,
      targetEl: target,
      linktext: f.path,
      sourcePath: p.file?.path ?? "",
    });
    // If Page Preview did not handle the hover, show a local text excerpt.
    if (hoverParent.current.hoverPopover || f.extension !== "md") return;
    let active = true;
    let popup: HTMLElement | undefined;
    const timer = win.setTimeout(async () => {
      if (hoverParent.current.hoverPopover) return;
      const text = await readPreview(p.app, f, 500).catch(() => t("error"));
      if (
        !active ||
        !target.isConnected ||
        hoverParent.current.hoverPopover ||
        !text
      )
        return;
      popup = doc.createElement("div");
      popup.className = "thex-hover-preview";
      popup.setAttribute("role", "tooltip");
      const heading = doc.createElement("strong");
      heading.textContent = row.title;
      popup.append(heading, text);
      doc.body.append(popup);
      const { width, height } = popup.getBoundingClientRect();
      popup.style.left =
        Math.max(8, Math.min(x, win.innerWidth - width - 8)) + "px";
      popup.style.top =
        Math.max(
          8,
          y + height + 24 < win.innerHeight ? y + 16 : y - height - 16,
        ) + "px";
    }, 450);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    function cancel() {
      active = false;
      win.clearTimeout(timer);
      popup?.remove();
      doc.removeEventListener("keydown", escape);
      doc.removeEventListener("scroll", cancel, true);
    }
    cancelPreview.current = cancel;
    doc.addEventListener("keydown", escape);
    doc.addEventListener("scroll", cancel, true);
  }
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
    // Notes related only by shared tags or properties have no link routes.
    if (row.count)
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
      aria-label={s.title ? undefined : row.title}
      onMouseEnter={preview}
      onMouseLeave={() => cancelPreview.current()}
      onMouseDown={() => cancelPreview.current()}
      onContextMenu={menu}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === "Enter") open(p, f);
      }}
      onClick={(e) => {
        if (
          !(e.target as HTMLElement).closest(
            ".thex-card button, .thex-card details",
          )
        )
          open(p, f);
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
        {row.shared.length > 0 && (
          <span className="thex-topics">{row.shared.join(" · ")}</span>
        )}
      </div>
      {image && <img loading="lazy" src={image} alt="" />}
      {s.preview && body && <p>{body}</p>}
      {s.mtime && (
        <time>{new Date(f.stat.mtime).toLocaleString(s.language)}</time>
      )}
      {s.paths && row.count > 0 && (
        <details onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>
            {t("paths")} ({row.count})
          </summary>
          <div ref={details} />
        </details>
      )}
    </article>
  );
}
