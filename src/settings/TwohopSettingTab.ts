import { Notice, PluginSettingTab, Setting } from "obsidian";
import type Enhanced from "../main";
import { BrokenLinks } from "../ui/LinkModals";
import { colors, choices, ranges, Key } from "./index";
export class TwohopSettingTab extends PluginSettingTab {
  constructor(private plugin: Enhanced) {
    super(plugin.app, plugin);
  }
  display() {
    const p = this.plugin,
      s = p.settings,
      t = p.t,
      el = this.containerEl;
    el.empty();
    const section = (label: string) => el.createEl("h3", { text: t(label) });
    const field = (key: Key) => {
      const v = s[key],
        setting = new Setting(el).setName(t(key));
      const set = (value: typeof v) => {
        Object.assign(s, { [key]: value });
        p.changed(key);
        if (key === "language") this.display();
      };
      if (key in choices)
        setting.addDropdown((d) => {
          for (const option of choices[key as keyof typeof choices])
            d.addOption(option, t(option));
          d.setValue(String(v)).onChange(set);
        });
      else if (typeof v === "boolean")
        setting.addToggle((d) => d.setValue(v).onChange(set));
      else if (typeof v === "number") {
        const [min, max] = ranges[key as keyof typeof ranges];
        setting
          .setDesc(
            min +
              " – " +
              max +
              (["depth", "budget", "length", "limit"].includes(key)
                ? ""
                : " px"),
          )
          .addText((d) => {
            d.inputEl.type = "number";
            d.inputEl.min = String(min);
            d.inputEl.max = String(max);
            d.setValue(String(v));
            d.inputEl.onchange = () => {
              const n = d.inputEl.valueAsNumber;
              if (Number.isInteger(n) && n >= min && n <= max) set(n);
              else d.setValue(String(s[key]));
            };
          });
      } else if (key in colors) {
        if (!v) setting.setDesc(t("theme"));
        setting.addColorPicker((d) =>
          d.setValue(v || "#888888").onChange((value) => {
            setting.setDesc("");
            set(value);
          }),
        );
      } else if (
        ["excludePaths", "excludeTags", "hidden", "keys"].includes(key)
      )
        setting
          .setDesc(t("lines"))
          .addTextArea((d) => d.setValue(v).onChange(set));
      else {
        if (["name", "folder", "tag"].includes(key))
          setting.setDesc(t("contains"));
        setting.addText((d) => {
          if (key === "since" || key === "until") d.inputEl.type = "date";
          d.setValue(v).onChange(set);
        });
      }
    };
    const fields = (...keys: Key[]) => keys.forEach(field);
    fields(
      "language",
      "position",
      "layout",
      "depth",
      "budget",
      "limit",
      "sort",
      "descending",
      "group",
    );
    section("virtualLink");
    el.createEl("p", { text: t("virtualHint") });
    if (p.virtual.locked) el.createEl("p", { text: t("locked") });
    fields("virtual", "showVirtual", "scope", "virtualMark");
    new Setting(el).setName(t("total")).setDesc(String(p.virtual.size));
    new Setting(el)
      .setName(t("broken"))
      .setDesc(String(p.brokenLinks().length))
      .addButton((b) =>
        b
          .setButtonText(t("brokenManage"))
          .onClick(() => p.show(new BrokenLinks(p), () => this.display())),
      );
    new Setting(el)
      .setName(t("exportJson"))
      .setDesc(t("exportHint"))
      .addButton((b) =>
        b.setButtonText(t("exportJson")).onClick(() => p.exportLinks()),
      );
    new Setting(el)
      .setName(t("importJson"))
      .setDesc(t("importHint"))
      .addButton((b) =>
        b.setButtonText(t("importJson")).onClick(() => {
          const input = el.ownerDocument.createElement("input");
          input.type = "file";
          input.accept = ".json,application/json";
          input.onchange = async () => {
            const file = input.files?.[0];
            if (!file) return;
            try {
              p.importLinks(await file.text());
              this.display();
            } catch {
              new Notice(t("importError"));
            }
          };
          input.click();
        }),
      );
    section("filters");
    fields(
      "out",
      "back",
      "via",
      "missing",
      "tags",
      "keys",
      "name",
      "folder",
      "tag",
      "exact",
      "since",
      "until",
      "excludePaths",
      "excludeTags",
      "hidden",
    );
    section("fields");
    el.createEl("p", { text: t("listHint") });
    fields(
      "title",
      "property",
      "preview",
      "image",
      "kind",
      "hop",
      "mtime",
      "paths",
    );
    section("sizes");
    fields(
      "autoWidth",
      "width",
      "autoHeight",
      "height",
      "gap",
      "padding",
      "stroke",
      "radius",
      "titleSize",
      "bodySize",
      "length",
      "imageSize",
    );
    section("palette");
    Object.keys(colors).forEach((k) => field(k as Key));
    new Setting(el).addButton((b) =>
      b.setButtonText(t("reset")).onClick(() => {
        Object.assign(s, colors);
        p.changed("background");
        this.display();
      }),
    );
  }
}
