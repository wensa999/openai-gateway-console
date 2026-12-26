import { memo, useEffect, useRef, useState, useSyncExternalStore, type SVGProps } from "react"
import { Compass, Shuffle, Wind } from "lucide-react"
import { GARDEN_NOTES, GARDEN_SCENES, GARDEN_STORAGE_KEY, localWatch, parseGardenPreferences, type GardenPreferences, type GardenScene } from "@/lib/inkGarden"
import { cn } from "@/lib/utils"
import "./InkGarden.css"

function readPreferences(openByDefault: boolean) {
  try { return parseGardenPreferences(localStorage.getItem(GARDEN_STORAGE_KEY), openByDefault) }
  catch { return parseGardenPreferences(null, openByDefault) }
}

function Leaf({ className, ...props }: SVGProps<SVGGElement>) {
  return <g className={cn("garden-leaf", className)} {...props}>
    <path d="M0 0C-5-6-8-14-4-25C3-18 7-8 0 0Z" />
    <path d="M0-2V-23M1-10l4-5M0-14l-4-4" fill="none" stroke="currentColor" strokeWidth=".7" opacity=".5" />
  </g>
}

function PlumBranch({ snow = false, bloom = false }) {
  return <g className="garden-plum" aria-hidden="true">
    <path d="M1250 247C1209 230 1165 194 1130 146C1102 109 1080 96 1070 69M1130 146C1090 140 1040 113 1008 83M1180 200C1152 158 1162 124 1187 103M1102 114C1118 95 1147 91 1160 56M1235 236C1238 201 1258 181 1293 168" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M1070 69C1082 72 1088 57 1078 47M1160 56C1151 44 1168 32 1180 38M1008 83C1006 70 990 69 982 77M1293 168C1299 148 1314 154 1324 141" fill="none" stroke="currentColor" strokeWidth="1.2" />
    <g className="garden-blossoms">
      {[[1097, 116], [1133, 144], [1159, 99], [1186, 102], [1075, 69], [1040, 107], [1145, 188], [1204, 221], [1287, 168], [1100, 89], [1167, 54], [1005, 81], [1222, 240], [1316, 145]].map(([x, y], i) =>
        <g key={i} transform={`translate(${x} ${y}) rotate(${(i * 39) % 180})`}>
          <circle r="2.2" fill="currentColor" opacity=".8" />
          {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cy="-3.7" rx="2.15" ry="3.15" transform={`rotate(${a})`} fill="var(--blossom)" />)}
          <circle cx=".6" cy="-.4" r=".6" fill="hsl(var(--gold))" /><circle cx="-.5" cy=".5" r=".45" fill="hsl(var(--gold))" />
        </g>)}
    </g>
    {snow ? <g fill="var(--snow)" opacity=".9">
      <path d="M1104 116Q1141 135 1168 179L1146 195Q1123 141 1102 123Z" />
      <path d="M1115 121Q1139 130 1158 164L1149 165Q1139 137 1115 125Z" />
      <path d="M1083 95Q1101 111 1126 130L1123 135Q1098 113 1081 102Z" />
      <path d="M1087 94q13-6 24-3l3 5q-12-3-25 3Z" /><path d="M1146 173Q1171 180 1184 198L1170 193Q1162 180 1146 177Z" />
      <g><circle cx="1038" cy="111" r="2.6" /><circle cx="1052" cy="107" r="1.7" /><circle cx="1181" cy="93" r="2.1" /></g>
      <circle cx="1145" cy="117" r="1.6" /><circle cx="1069" cy="96" r="1.3" />
      <g fill="var(--plum-shadow)"><circle cx="1137" cy="133" r="2.7" /><circle cx="1152" cy="173" r="2.3" /><circle cx="1166" cy="199" r="1.8" /></g>
    </g> : null}
    {bloom ? <g className="garden-bloom" fill="var(--blossom)">
      {[[1087, 100, 0], [1168, 81, 3], [1218, 207, 1], [1034, 115, 2]].map(([x, y, d]) => <g key={d} transform={`translate(${x} ${y}) rotate(${d * 77})`}>
        <ellipse cy="-4" rx="2.7" ry="4.2" /><ellipse cy="4" rx="2.7" ry="4.2" /><ellipse cx="-4" rx="4.2" ry="2.7" /><ellipse cx="4" rx="4.2" ry="2.7" transform="rotate(25)" />
        <circle r="1.6" fill="hsl(var(--gold))" />
      </g>)}
    </g> : null}
  </g>
}

const InkGardenScene = memo(function InkGardenScene({ scene, motion, lit }: { scene: GardenScene; motion: boolean; lit: boolean }) {
  const snowy = scene === "snow"
  return <svg viewBox="0 0 1280 320" preserveAspectRatio="xMidYMid slice" className="garden-art" data-scene={scene} data-motion={motion ? "on" : "off"} data-lit={lit ? "on" : "off"} role="img" aria-label={GARDEN_SCENES.find((item) => item.id === scene)?.description}>
    <defs>
      <linearGradient id="ink-garden-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" className="garden-sky-a" /><stop offset="100%" className="garden-sky-b" />
      </linearGradient>
      <linearGradient id="ink-garden-far" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" className="garden-ridge-light" /><stop offset="100%" className="garden-ridge-ground" />
      </linearGradient>
    </defs>
    <rect width="1280" height="320" fill="url(#ink-garden-sky)" />
    <circle className="garden-sun" cx="942" cy="76" r="47" />
    <circle cx="942" cy="76" r="55" fill="none" className="garden-sun-ring" />
    <g className="garden-stars" fill="hsl(var(--gold))">
      {[[58, 57, 1.6], [161, 48, 1], [224, 91, 1.7], [335, 55, 1.15], [452, 88, 1.3], [553, 39, 1.6], [679, 67, 1], [1053, 39, 1.2], [1190, 80, 1.2]].map(([x, y, r], i) => <g key={i}><circle cx={x} cy={y} r={r} /><path d={`M${x - r * 3} ${y}H${x + r * 3}M${x} ${y - r * 3}V${y + r * 3}`} stroke="hsl(var(--gold))" strokeWidth=".6" opacity=".45" /></g>)}
    </g>
    <g className="garden-clouds" fill="none" strokeLinejoin="round">
      <path d="M382 96h105c15 0 27-15 12-28-5-6-17-8-23-3-2-20-27-25-35-8-17-8-32 3-23 17-16-2-24 8-15 16h93" />
      <path d="M582 87q15-17 30 0M597 84q13-17 26 0M633 87h37M906 121h96c19 0 28-18 11-27-8-4-15-3-19 1-14-14-30-8-33 4-20-7-34 9-14 16h77" />
      <path d="M707 148q17-4 34 0t34 0M706 155q18-4 36 0t36 0" className="garden-mist" />
    </g>
    <g className="garden-window-moon" opacity=".35">
      <circle cx="1154" cy="89" r="33" fill="none" stroke="hsl(var(--gold) / .25)" /><path d="M1154 66a23 23 0 1 0 10 36a18 18 0 0 1-10-36Z" fill="hsl(var(--gold))" />
    </g>
    <g className="garden-grain" fill="none" stroke="var(--water-light)" strokeWidth="1">
      {Array.from({ length: 38 }, (_, i) => { const x = 64 + ((i * 83) % 1170); const y = 44 + ((i * 31) % 155); return <path key={i} d={scene === "rain" ? `M${x} ${y}l-8 19M${x + 4} ${y - 10}l-2 7` : `M${x} ${y}l-2 4M${x + 3} ${y}l-2 3`} /> })}
    </g>
    <g className="garden-far-hills" style={{ transform: scene === "rain" ? "translateX(-22px)" : scene === "snow" ? "translateX(15px)" : undefined }}>
      <path className="garden-far-outer" d="M0 320V204Q42 204 64 180T111 126Q131 117 145 98L162 70Q184 72 211 118Q228 138 251 132Q283 125 311 152Q349 187 394 165Q438 139 476 104L491 106Q504 128 528 140Q563 172 602 131Q643 85 697 85Q721 91 748 130Q783 175 827 161Q866 145 895 157Q934 195 965 162Q1010 117 1043 115Q1067 124 1099 168Q1152 203 1204 174Q1255 172 1280 204V320Z" />
      <path d="M0 218Q66 188 129 209T253 232Q342 193 410 215T555 212Q620 206 691 185T808 217Q902 248 1007 205T1163 213Q1230 225 1280 216V320H0Z" fill="url(#ink-garden-far)" opacity=".57" />
      <g className="garden-far-detail">
        <path d="M64 180l24-35 31 6 17-60 19-36 17 29 16 45 32 36-23-10-24-10-21 13-26 15-26-8-26 16Z" />
        <path d="M697 85l21 26 14 30 15-5 22-11 28 35-25-11-20 5-18-6-23 12-25-14-29-26-22-29Z" />
        <path d="M1002 133l41-16 24 45-21-9-13-11-14 19-25-11-20 22Z" />
        <path d="M127 113l9-17 14 13-14-4Z M162 70l10-11 4 17Z M311 152l13-19 9 24Z M476 104l16-19 8 22Z M697 85l12-12 5 18Z M1043 115l14-17 8 28Z" className="garden-snowcap" />
      </g>
    </g>
    <g className="garden-mid-hills">
      <path className="garden-mid-outer" d="M0 320V227Q51 226 88 207L92 203Q133 162 171 186Q202 208 228 196Q260 182 286 209Q321 239 365 230Q404 222 428 237Q460 251 485 224Q503 211 528 225Q573 248 628 235Q663 219 704 201Q719 201 740 219Q774 237 820 229Q867 222 919 245Q969 261 1007 231Q1052 206 1091 231Q1155 262 1217 244Q1254 236 1280 247V320Z" />
      <path className="garden-mid-detail" d="M0 260Q33 257 88 246L171 207Q202 236 250 220L286 218Q343 250 397 248Q429 247 485 245L528 224Q594 256 639 249Q691 241 754 237Q817 250 866 250Q921 263 965 254Q1024 238 1072 242Q1126 261 1174 259Q1247 249 1280 257V320H0Z" />
    </g>
    <g className="garden-pavilion">
      <path className="garden-hill-area" d="M0 303 112 282 222 288 298 303 650 308 808 286 918 279 1004 300 1124 289 1280 303V320H0Z" />
      <g className="garden-trees">
        {[60, 81, 111, 122, 961, 983, 1003].map((x, i) => <g key={x} transform={`translate(${x} ${284 + (i % 3) * 2})`}>
          <path d={`M-1 0Q${i % 2} -21 3 -45`} fill="none" stroke="currentColor" strokeWidth="2" />
          <g fill="var(--garden-tree)">
            <ellipse cx="-6" cy="-31" rx="16" ry="5" transform="rotate(-30 -6 -31)" /><ellipse cx="4" cy="-43" rx="19" ry="6" transform="rotate(-24 4 -43)" />
            <ellipse cx="-3" cy="-53" rx="17" ry="5" transform="rotate(-29 -3 -53)" /><ellipse cx="10" cy="-29" rx="16" ry="5" transform="rotate(-30 10 -29)" />
            <ellipse cx="-9" cy="-16" rx="12" ry="4" transform="rotate(-27 -9 -16)" />
          </g>
        </g>)}
      </g>
      <g className="garden-pavilion-house" transform="translate(167 257)">
        <path d="M-36-16Q-15-28 0-47Q19-29 36-16L26-17 23-9-27-9-25-15Z" fill="var(--garden-roof)" />
        <path d="M-33-18q17-5 33-34q15 28 33 35" fill="none" stroke="hsl(var(--gold))" strokeWidth=".7" opacity=".45" />
        <g fill="none" stroke="var(--garden-wood)" strokeWidth="2.3"><path d="M-19-8v23M19-8v23M-23-1h46M-17 4v9M0-7v23M16 5v8" /></g>
        <path d="M-15 15H12V-3H-15Z" fill="var(--garden-light)" /><path d="M1 2 7 14H-5Z" fill="var(--garden-shadow)" />
        <path d="M-40 17H42" stroke="var(--garden-wood)" strokeWidth="3" />
      </g>
      <g className="garden-water">
        <path className="garden-water-base" d="M0 320V301Q80 292 224 301T567 304T903 299T1280 301V320Z" />
        <g fill="none" stroke="var(--water-light)" strokeWidth="1.3" className="garden-ripples">
          <path d="M80 305h95M41 311h37M60 315h33M320 302h111M291 309h55M560 308h89M510 314h36M725 303h107M693 310h55M749 316h43M966 298h88M976 307h61M1110 300h72M1156 312h62M1211 317h29" />
          <path d="M436 308q11-4 22 0t22 0M619 300q9-4 18 0t18 0M1040 312q12-4 24 0t24 0" />
        </g>
        <g className="garden-reflection" fill="var(--water-light)" opacity=".47">
          <path d="M169 321 190 319 175 316 183 313 166 314 174 311Z" />
          <path d="M940 304h29l-8 4h-38ZM923 311h42l-14 4h-29Z" />
        </g>
      </g>
      <g className="garden-boat">
        <g className="garden-boat-bob">
          <path d="M328 276L541 270L510 284Q430 294 357 285Z" fill="var(--garden-boat)" />
          <path d="M349 279H516" stroke="var(--water-light)" strokeWidth=".8" />
          <path d="M425 276Q408 257 447 242L478 243L491 273Z" fill="var(--garden-roof)" />
          <path d="M431 273Q427 256 455 248L473 248L480 274Z" fill="var(--garden-light)" />
          <g stroke="var(--garden-wood)" strokeWidth="1"><path d="M449 276v-25M462 276v-25M441 264h34M470 275v-22M479 275l5-23" /></g>
          <path d="M406 276V218" stroke="var(--garden-wood)" strokeWidth="1.3" />
          <circle className="garden-boat-lantern" cx="406" cy="220" r="9" fill="var(--lantern-glow)" />
          <path d="M401 217h10l-2 7h-6Z" fill="var(--lantern)" /><path d="M406 224v6" stroke="var(--lantern)" strokeWidth=".7" />
          <path d="M560 260 503 223 501 227 552 263Z" fill="var(--garden-wood)" />
          <g className="garden-sailor" fill="var(--garden-ink)">
            <circle cx="524" cy="249" r="5" /><path d="M518 254h12l6 11h-21Z" /><path d="M523 264 518 275h8l5-11Z" />
            <path d="M517 255 541 259 523 261Z" />
          </g>
        </g>
        <g className="garden-boat-wake" fill="none" stroke="var(--water-light)" strokeWidth="1.2">
          <path d="M371 290Q528 303 589 293Q605 290 579 288Q472 294 371 286M316 286Q301 289 295 291M307 280Q293 280 282 283" />
        </g>
      </g>
      </g>
      <g className="garden-flock">
        <g className="garden-crane" transform="translate(294 56)">
          <path d="M-10 9Q-3-5 14-6Q27-5 30-10L40-13 33-8 29-5Q15-1 8 9L14 14 2 11-7 15Z" fill="var(--garden-ink)" />
          <path d="M-8 8Q-35-14-45-8Q-26-3-13 11Q2-11 18-12Q28-8 13-5Q1-6-7 12Z" fill="var(--garden-ink)" />
          <circle cx="36" cy="-11" r="1.4" fill="var(--blossom)" /><circle cx="31" cy="-9" r="1.2" fill="hsl(var(--seal))" />
        </g>
        <g className="garden-crane garden-crane-two" transform="translate(375 93) scale(.58)">
          <path d="M-10 9Q-3-5 14-6Q27-5 30-10L40-13 33-8 29-5Q15-1 8 9L14 14 2 11-7 15Z" fill="var(--garden-ink)" />
          <path d="M-8 8Q-35-14-45-8Q-26-3-13 11Q2-11 18-12Q28-8 13-5Q1-6-7 12Z" fill="var(--garden-ink)" />
        </g>
      </g>
      <g className="garden-branches">
        <g transform="translate(57 79) rotate(-14)"><path d="M-39 0Q-14-7 10-11T58-35M9-9Q19-26 34-32M-9-5Q-24-14-27-24" fill="none" stroke="var(--garden-ink)" strokeWidth="2" strokeLinecap="round" />
          {[[-19, -8, -38], [21, -19, 26], [42, -22, -20], [52, -33, 44], [8, -5, 67], [-23, -17, -36]].map(([x, y, r], i) => <Leaf key={i} className={snowy ? "garden-leaf-snow" : undefined} transform={`translate(${x} ${y}) rotate(${r}) scale(${scene === "rain" ? 1.35 : 1})`} style={{ color: "var(--garden-tree)", animationDelay: `${-i * .9}s` }} />)}
        </g>
      </g>
      <g className="garden-lanterns"><g className="garden-wire"><path d="M146 136Q268 160 407 130M872 103Q1001 130 1109 110" fill="none" stroke="hsl(var(--gold))" strokeWidth=".9" /><g className="garden-hanging">
        {[[172, 140, 12], [218, 147, 15], [253, 147, 11], [321, 144, 14], [367, 137, 11], [899, 113, 11], [936, 118, 14], [982, 124, 12], [1029, 125, 16], [1079, 119, 11]].map(([x, y, s], i) => <g key={i} transform={`translate(${x} ${y})`}>
          <path d="M0 0v5" stroke="hsl(var(--gold))" strokeWidth=".9" />
          <ellipse cx="0" cy={8 + s * .7} rx={s * 1.37} ry={s * 1.63} fill="var(--lantern-glow)" className="garden-lantern-halo" />
          <g className="garden-lantern" style={{ animationDelay: `${-i * .67}s` }}>
            <ellipse cy={8 + s * .7} rx={s * .84} ry={s * 1.15} fill="var(--lantern)" />
            <path d={`M${-s * .48} 8q${s * .3} ${s * .7} 0 ${s * 1.4}M${s * .48} 8q${-s * .3} ${s * .7} 0 ${s * 1.4}`} fill="none" stroke="var(--lantern-shine)" strokeWidth=".7" />
            <path d={`M${-s * .46} 8h${s * .92}M${-s * .38} ${8 + s * 1.8}h${s * .76}`} stroke="hsl(var(--gold))" strokeWidth="1.5" />
            <path d={`M0 ${8 + s * 2.2}v${s * .8}M${-s * .23} ${8 + s * 3.1}l${s * .13} ${s * .8}M${s * .22} ${8 + s * 3}v${s * .9}`} stroke="hsl(var(--gold))" strokeWidth=".9" />
          </g>
        </g>)}
      </g></g>
      </g>
      <PlumBranch snow={snowy} bloom={scene === "clear"} />
      <g className="garden-petals">
        {[[160, 155], [227, 193], [323, 179], [438, 104], [648, 113], [765, 203], [825, 92], [995, 164]].map(([x, y], i) => <path key={i} d="M0 0q4-3 6 0q0 4-4 3q-3-1-2-3Z" transform={`translate(${x} ${y}) rotate(${i * 31}) scale(${snowy ? .8 : .65 + (i % 3) * .3})`} fill={snowy ? "var(--snow)" : "var(--blossom)"} style={{ animationDelay: `${-i * 1.35}s` }} />)}
      </g>
      <g className="garden-foreground" fill="none">
        <path d="M22 320Q11 299 14 284M15 301Q1 294 2 284M19 310Q31 301 33 292M66 320Q57 303 65 291" stroke="var(--garden-tree)" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M1225 320Q1242 300 1233 283M1238 308Q1253 300 1258 287M1229 297Q1210 290 1215 282" stroke="var(--garden-tree)" strokeWidth="1.8" strokeLinecap="round" />
        <g stroke="hsl(var(--gold))" opacity=".75"><path d="M1248 312h12M1241 314l4-20 4 19M1252 301l6-9 2 14" /></g>
      </g>
    </svg>
})

const STAMPS = ["墨驿", "清欢", "自得", "随喜"]
const motionQuery = "(prefers-reduced-motion: reduce)"
function subscribeMotion(listener: () => void) {
  const media = window.matchMedia(motionQuery)
  media.addEventListener("change", listener)
  return () => media.removeEventListener("change", listener)
}
function subscribeVisibility(listener: () => void) {
  document.addEventListener("visibilitychange", listener)
  return () => document.removeEventListener("visibilitychange", listener)
}

// 独立于 useHome 的秒级刷新。只在偏好、时辰或可见性变化时重渲染。
export const InkGarden = memo(function InkGarden() {
  const [preferences, setPreferences] = useState<GardenPreferences>(() => readPreferences(window.innerWidth >= 768))
  const [note, setNote] = useState(0)
  const [stamp, setStamp] = useState(0)
  const [epoch, setEpoch] = useState(() => Date.now())
  const [inView, setInView] = useState(true)
  const root = useRef<HTMLElement>(null)
  const reduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(motionQuery).matches, () => true)
  const visible = useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => false)
  const open = preferences.open

  useEffect(() => {
    const tick = () => { if (!document.hidden) setEpoch(Date.now()) }
    const timer = window.setInterval(tick, 30000)
    document.addEventListener("visibilitychange", tick)
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick) }
  }, [])

  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting))
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    try { localStorage.setItem(GARDEN_STORAGE_KEY, JSON.stringify(preferences)) } catch { /* 无持久存储仍可操作 */ }
  }, [preferences])

  const change = (update: Partial<GardenPreferences>) => setPreferences((previous) => ({ ...previous, ...update }))
  const watch = localWatch(new Date(epoch))
  const motion = open && inView && visible && preferences.motion && !reduced

  return (
    <section ref={root} aria-labelledby="ink-garden-title" aria-describedby="ink-garden-note" data-motion={motion ? "on" : "off"} className="ink-garden surface panel-card mb-5">
      <header className="flex min-h-[60px] flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="garden-mini-seal font-calligraphy" aria-hidden="true">游</span>
          <div className="min-w-0">
            <h2 id="ink-garden-title" className="font-display text-[17px] font-semibold tracking-[0.12em]">山水小卷</h2>
            {open && <p className="mt-0.5 text-[11px] tracking-[0.07em] text-muted-foreground">墨驿游园 · 原创互动小品</p>}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <span className="garden-time hidden items-center gap-1.5 rounded-full border border-gold/30 bg-gold/[.055] px-2.5 py-1 font-display text-xs text-foreground sm:inline-flex" title={`${watch.range} · 本机时间`}>
            <span className="size-1 rounded-full bg-destructive/85" aria-hidden="true" />
            {watch.name}<span className="text-muted-foreground">· {watch.alias}</span>
          </span>
          <button type="button" className="garden-small-button" aria-expanded={open} aria-controls="ink-garden-paper" aria-label={open ? "收起山水小卷" : "展开山水小卷"} onClick={() => change({ open: !open })}>{open ? "收卷" : "展卷"}</button>
        </div>
      </header>
      <div id="ink-garden-paper" className="garden-body" hidden={!open}>
        <div className="garden-paper">
          <div className="garden-canvas">
            <InkGardenScene scene={preferences.scene} motion={motion} lit={preferences.lit} />
            <span className="garden-canvas-title font-calligraphy" aria-hidden="true">闲看云起</span>
            <button type="button" className="garden-stamp" aria-label="落一枚闲章" title="点一下，落枚闲章" onClick={() => setStamp((value) => (value + 1) % STAMPS.length)}>
              <span key={stamp} className="garden-stamp-ink font-calligraphy">{STAMPS[stamp]}</span>
              <span className="garden-stamp-hint">落印</span>
            </button>
          </div>
          <aside className="garden-sidebar" aria-label="赏景小趣">
            <div className="garden-note-wrap">
              <div className="flex items-center gap-2">
                <span className="font-display text-xs tracking-[0.18em] text-gold">今日一笺</span>
                <span className="h-px flex-1 bg-gold/20" />
                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{note + 1} / {GARDEN_NOTES.length}</span>
              </div>
              <div className="garden-note" aria-live="polite" aria-atomic="true">
                <span key={note} className="garden-note-lines font-display">
                  <span>{GARDEN_NOTES[note][0]}</span><span>{GARDEN_NOTES[note][1]}</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <button type="button" className="garden-button" onClick={() => setNote((value) => (value + 1) % GARDEN_NOTES.length)}>
                  <Shuffle className="size-3" aria-hidden="true" />换一笺
                </button>
                <span className="text-[10px] tracking-widest text-muted-foreground">墨驿自题</span>
              </div>
            </div>
            <div className="garden-controls">
              <div className="grid w-full grid-cols-3 gap-1" role="group" aria-label="园中景致">
                {GARDEN_SCENES.map((item) => <button key={item.id} type="button" className="garden-tab font-display" aria-pressed={preferences.scene === item.id} title={item.description} onClick={() => change({ scene: item.id })}>
                  <svg aria-hidden="true" viewBox="0 0 16 14" className="size-3"><path d="M1 11 6 5l3 4 2-2 4 4M2 2h3" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
                  {item.name}
                </button>)}
              </div>
              <div className="flex w-full flex-wrap justify-between gap-1.5">
                <button type="button" className="garden-small-button" aria-pressed={preferences.lit} aria-label={preferences.lit ? "熄灯" : "掌灯"} onClick={() => change({ lit: !preferences.lit })}>
                  <span className={cn("garden-bulb", preferences.lit && "garden-bulb-on")} aria-hidden="true" />{preferences.lit ? "熄灯" : "掌灯"}
                </button>
                <button type="button" className="garden-small-button" aria-pressed={preferences.motion && !reduced} aria-label="山水动效" disabled={reduced} title={reduced ? "已遵循系统减少动态效果设置" : "切换动景与静景"} onClick={() => change({ motion: !preferences.motion })}>
                  <Wind className="size-3" aria-hidden="true" />{preferences.motion && !reduced ? "动景" : "静景"}
                </button>
                <button type="button" className="garden-small-button" aria-label="重置小卷" onClick={() => { setPreferences({ open, motion: true, lit: true, scene: "clear" }); setNote(0); setStamp(0) }}>
                  <Compass className="size-3" aria-hidden="true" />重置
                </button>
              </div>
              <p className="garden-caption">本机 · {watch.name}（{watch.range}）{reduced ? " · 系统静景" : ""}</p>
            </div>
          </aside>
        </div>
        <p id="ink-garden-note" className="garden-footnote">赏景不扰正事 · 景致、灯火与动效仅记在此浏览器，不改动已保存的网关设置。<span className="garden-footer-motto" aria-hidden="true">{preferences.scene === "clear" ? "山色入画，清心自得" : preferences.scene === "rain" ? "轻雨敲窗，听风入巷" : "晴雪初霁，梅影横窗"}</span></p>
      </div>
    </section>
  )
})
