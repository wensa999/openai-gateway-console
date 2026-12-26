// 纯展示偏好，与网关配置、密钥和路由完全隔离。
export const GARDEN_STORAGE_KEY = "gw_ink_garden_v1"
export const GARDEN_SCENES = [
  { id: "clear", name: "晴山", description: "青山晴日、飞鹤行舟、临水小亭" },
  { id: "rain", name: "烟雨", description: "江南烟雨、远山薄雾、灯下听雨" },
  { id: "snow", name: "霁雪", description: "山间落雪、朱梅映水、暖灯候归" },
] as const
export type GardenScene = typeof GARDEN_SCENES[number]["id"]
export type GardenPreferences = { open: boolean; motion: boolean; lit: boolean; scene: GardenScene }

// 为这个界面撰写的小笺，不冒用古人署名，也不关联系统运行状态。
export const GARDEN_NOTES = [
  ["借一窗山色", "留半刻清闲"],
  ["云过青峰慢", "灯随夜色温"],
  ["把远山收入小卷", "让心事暂泊轻舟"],
  ["檐下听微雨", "案前看新晴"],
  ["一盏灯候归人", "一幅山水待知音"],
  ["清风翻过书页", "好景留在此间"],
] as const

export function parseGardenPreferences(raw: string | null, openByDefault: boolean): GardenPreferences {
  const defaults: GardenPreferences = { open: openByDefault, motion: true, lit: true, scene: "clear" }
  try {
    const value: unknown = raw ? JSON.parse(raw) : null
    if (!value || typeof value !== "object" || Array.isArray(value)) return defaults
    const data = value as Record<string, unknown>
    return {
      open: typeof data.open === "boolean" ? data.open : defaults.open,
      motion: typeof data.motion === "boolean" ? data.motion : defaults.motion,
      lit: typeof data.lit === "boolean" ? data.lit : defaults.lit,
      scene: GARDEN_SCENES.some((scene) => scene.id === data.scene) ? data.scene as GardenScene : defaults.scene,
    }
  } catch {
    return defaults
  }
}

const WATCHES = [
  ["子时", "夜半", "23:00–00:59"], ["丑时", "鸡鸣", "01:00–02:59"],
  ["寅时", "平旦", "03:00–04:59"], ["卯时", "日出", "05:00–06:59"],
  ["辰时", "食时", "07:00–08:59"], ["巳时", "隅中", "09:00–10:59"],
  ["午时", "日中", "11:00–12:59"], ["未时", "日昳", "13:00–14:59"],
  ["申时", "晡时", "15:00–16:59"], ["酉时", "日入", "17:00–18:59"],
  ["戌时", "黄昏", "19:00–20:59"], ["亥时", "人定", "21:00–22:59"],
] as const

// 使用浏览器设备本地时间；时辰名只作文化展示，不推算天文日出或节气。
export function localWatch(date: Date) {
  const hour = date.getHours()
  if (!Number.isFinite(hour)) return { name: "—", alias: "", range: "" }
  const [name, alias, range] = WATCHES[Math.floor(((hour + 1) % 24) / 2)]
  return { name, alias, range }
}
