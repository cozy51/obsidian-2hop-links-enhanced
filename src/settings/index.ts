export const colors = {
  outColor: "#3276ce",
  backColor: "#198653",
  viaColor: "#d47a19",
  virtualColor: "#b0428f",
  background: "",
  border: "",
  titleColor: "",
  hover: "",
  badge: "#7254b3",
};
export const ranges = {
  depth: [1, 3],
  budget: [50, 50000],
  limit: [1, 1000],
  width: [120, 720],
  height: [80, 800],
  gap: [0, 48],
  padding: [0, 48],
  stroke: [0, 8],
  radius: [0, 48],
  titleSize: [10, 40],
  bodySize: [9, 32],
  length: [1, 2000],
  imageSize: [20, 400],
};
export const choices = {
  language: ["ja", "en"],
  position: ["bottom", "top", "left", "right", "tab"],
  layout: ["cards", "list"],
  sort: ["name", "ctime", "mtime", "hop", "count", "random"],
  group: ["none", "kind", "hop", "folder"],
  exact: ["all", "1", "2", "3"],
  scope: ["all", "normalOnly", "virtualOnly"],
};
export const DEFAULT_SETTINGS = {
  language: "ja",
  position: "bottom",
  layout: "cards",
  depth: 2,
  budget: 5000,
  limit: 100,
  out: true,
  back: true,
  via: true,
  missing: true,
  virtual: true,
  showVirtual: true,
  scope: "all",
  virtualMark: true,
  tags: true,
  keys: "",
  property: "",
  name: "",
  folder: "",
  tag: "",
  exact: "all",
  since: "",
  until: "",
  excludePaths: "",
  excludeTags: "",
  hidden: "",
  sort: "hop",
  descending: false,
  group: "kind",
  title: true,
  preview: true,
  image: true,
  kind: true,
  hop: true,
  mtime: true,
  paths: true,
  autoWidth: true,
  width: 240,
  autoHeight: true,
  height: 220,
  gap: 10,
  padding: 12,
  stroke: 1,
  radius: 10,
  titleSize: 16,
  bodySize: 13,
  length: 120,
  imageSize: 88,
  ...colors,
};
export type Settings = typeof DEFAULT_SETTINGS;
export type Key = keyof Settings;
export function restore(data: Partial<Settings> | null) {
  const s = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(s) as Key[]) {
    const v = data?.[key],
      opts = choices[key as keyof typeof choices],
      range = ranges[key as keyof typeof ranges];
    if (typeof v !== typeof s[key] || (opts && !opts.includes(String(v))))
      continue;
    if (
      typeof v === "number" &&
      (!Number.isInteger(v) || v < range[0] || v > range[1])
    )
      continue;
    if (key in colors && v && !/^#[a-f0-9]{6}$/i.test(String(v))) continue;
    Object.assign(s, { [key]: v });
  }
  return s;
}
export async function saveSettings(plugin: {
  settings: Settings;
  /** Links registered in v1.1.x. No longer used, but never thrown away. */
  legacyLinks?: unknown;
  saveData: (s: unknown) => Promise<void>;
}) {
  await plugin.saveData({
    ...plugin.settings,
    ...(plugin.legacyLinks !== undefined && {
      virtualLinks: plugin.legacyLinks,
    }),
  });
}
