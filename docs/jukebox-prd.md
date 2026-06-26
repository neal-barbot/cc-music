# cc-music 点歌台 PRD + 技术架构

> 版本 v0.1 · 2026-06-26 · 状态：待评审
> 一句话：把 cc-music 从"跟随编码调速的单曲播放器"演进为**跟着 AI coding 自动选歌 / 切歌 / 生成的私人 FM**——AI 时代的网易云音乐。

---

## 第一部分：PRD

### 1. 背景与问题

现状 cc-music 已跑通 `CC hook → daemon → OutputSessionController → Swift player` 链路，能根据编码强度（energy）实时调节单曲的播放速度与音量。但它**只放一首固定曲**（克罗地亚狂想曲），存在三个产品缺口：

1. **不对味**——古典钢琴会抢注意力，违背"氛围锚点、不抢注意"的初衷。
2. **不是"我的"**——固定公共曲目，没有情绪所有权。
3. **不会变**——整个 session 一首循环，听觉疲劳。

### 2. 产品定位

> **网易云是"推荐时代"——在存量曲库里找最对的一首。**
> **cc-music 是"生成时代"——找不到最对的，就当场造一首。**

差异化来自两点：
- **更强的信号**：真实编码行为（语言 / 阶段 / 强度 / 时段），实时，比"点击播放"准一个量级。
- **凭空生成**：曲库命不中时，调 AI 音乐 API 生成专属曲入库复用。

### 3. 目标用户

使用 Claude Code / Codex 做长时间编码的开发者；macOS；希望有"被陪伴的心流氛围"而非主动管理播放列表。

### 4. 核心循环（北极星）

```
用户开始 coding
  → 点歌台读取上下文（语言/时段/mood）→ 从曲库选一首匹配的，淡入
  → 编码进行中 → energy 引擎实时调速调音量（已有能力）
  → 编码阶段变化 / 当前曲循环够久 → 点歌台切下一首
  → 曲库没有对味的 → 后台触发 AI 生成，入库待播（不阻塞当前播放）
  → 用户停下 / session 结束 → 淡出
```

**北极星指标**：`音乐随 session 开启的时长占比 × 连续使用天数（留存）`
**生成侧健康度**：`生成曲被实际播放/循环的比例`（避免烧钱生成没人听的曲）

### 5. 范围

**v1（本文档落地目标）— "写代码时的私人 FM"**
- 多曲本地曲库 + 元数据（mood / bpm / 适配语言）
- 点歌台：消费 hook 事件，决定"放哪首 / 何时切歌"
- 选歌信号 v1：项目语言 + 时段 + 随机兜底
- 复用现有 energy 引擎做演奏（淡入淡出 / 调速）
- AI 生成：**只留抽象接口插槽，不接真实 API**

**v2（后续）**
- 接入一家真实音乐生成 API（优先 ElevenLabs / Mubert，详见记忆 music-api-suppliers）
- 红心 / 反馈闭环（"这首对味"喂回点歌台）
- 场景歌单（debug / 深夜 / 重构）

### 6. 非目标（明确不做，防止 boil the ocean）

- ❌ 社区 / 评论区 / UGC（单人做不动，先跳过）
- ❌ GUI / 可视化面板（保持 CLI + debug log）
- ❌ 实时生成流（多小时日活成本会爆，详见选型记忆）
- ❌ v1 不接真实生成 API（先证明"选歌+切歌"对，再花钱生成）
- ❌ 跨平台（仍 macOS only）

### 7. 关键产品规则（单位经济学护栏）

生成走 **"先查本地库命中 → 命不中才触发生成 → 生成结果进库复用"**。库越用越大，生成频率随时间下降，单位成本递减。保证规模化时不被生成成本拖垮。

---

## 第二部分：技术架构

### 8. 现状架构（复用部分）

```
notify-hook.js → socket → daemon.js → OutputSessionController → MusicController → audio_player.swift
```

`OutputSessionController` 现在直接对**单曲**调 rate/volume。点歌台要插在它**之上**：点歌台决定"放哪首"，OutputSessionController 降级为"演奏当前曲"的乐手。

### 9. 目标架构（v1）

```
notify-hook.js
     │ activity-start / progress / stop（已有归一化事件）
     ▼
  daemon.js
     │
     ▼
  Jukebox（新增·大脑）──────────────┐
     │  selectTrack / shouldSwitch  │ 查询
     │  maybeRequestGeneration      ▼
     │                        TrackLibrary（新增·曲库）
     │                              │
     │  loadTrack(path) + play      │  命不中
     ▼                              ▼
  OutputSessionController（复用·演奏）   MusicProvider（新增·生成抽象层，v1 为 stub）
     │  energy → rate/volume
     ▼
  MusicController → audio_player.swift（复用）
```

**职责边界**：
- **Jukebox**：消费事件流，决策"选哪首 / 何时切 / 何时生成"。**不碰音频细节。**
- **OutputSessionController**：拿到"当前该放的曲"后，负责 playLoop / energy 调速调音量 / 淡入淡出。**不决策选曲。**
- 二者通过一个回调解耦：Jukebox 调 `controller.setTrack(track)` 触发换曲，controller 继续吃 progress 事件做演奏。

### 10. 新增模块设计

#### 10.1 `src/track-library.js`（纯模块，可单测）
管理曲库元数据与匹配。无副作用（不读硬盘音频、不播放）。

```
Track 元数据结构（不可变对象）:
{
  id: string,
  path: string,            // 本地音频绝对路径
  title: string,
  source: "local" | "generated",
  moods: string[],         // ["calm","focus","late-night"]
  bpm: number,
  languages: string[],     // 适配编码语言 ["rust","python"]; [] = 通用
  energyBaseline: number,  // 0~1，这首曲的基线能量
  createdAt: number,
}

导出函数（纯）:
- createLibrary(tracks): Library
- matchTracks(library, context): Track[]   // 按上下文打分排序
- scoreTrack(track, context): number        // 语言+时段+mood 加权
- pickTrack(library, context, opts): Track | null  // 带"避免连播同一首"
```

`context`（点歌信号，由 daemon 从环境/hook 提取）：
```
{ language?: string, hour: number, mood?: string, recentTrackIds: string[] }
```

#### 10.2 `src/music-provider.js`（生成抽象层，v1 stub）
为接入真实 API 预留的统一接口。v1 只实现一个永远返回 null 的 `NullProvider`，证明插槽可用。

```
interface MusicProvider {
  isAvailable(): boolean
  // 异步生成；返回新 Track 元数据 + 落地的 path，失败返回 null（fail-open）
  generate(prompt: GenerationRequest): Promise<Track | null>
}

GenerationRequest = {
  moods: string[], bpm: number, languages: string[],
  durationSec: number, instrumental: true
}

v1: class NullProvider { isAvailable() { return false } async generate() { return null } }
v2: class ElevenLabsProvider / MubertProvider 实现同接口
```

`src/prompt-builder.js`（v2 再做）：`context → GenerationRequest`。v1 先不建。

#### 10.3 `src/jukebox.js`（决策大脑）
持有 library + provider，监听事件，驱动 controller 换曲。

```
class Jukebox {
  constructor(config, library, provider, controller, deps)

  // 由 daemon 在每个事件后调用
  onActivityStart(context)   // 选首歌，controller.setTrack + 开始
  onActivityProgress(event)  // 透传给 controller 做 energy 演奏；
                             // 检查 shouldSwitch（曲循环够久/阶段变化）→ 换曲
  onActivityStop()           // controller 淡出

  // 内部
  #selectAndPlay(context)
  #maybeSwitch(context)
  #maybeRequestGeneration(context)  // 命不中→后台 provider.generate，不阻塞
}
```

**换歌触发规则 v1**（保守，避免频繁切歌打断心流）：
- 当前曲连续循环 ≥ `minTrackPlayMs`（默认 4–6 min）**且** 处于低能量/cooldown 窗口 → 才切（在自然的安静处换，不在高强度时打断）。
- session 内不重复连播同一首（`recentTrackIds`）。

### 11. 对现有代码的最小改动

| 文件 | 改动 |
|---|---|
| `src/output-session-controller.js` | 新增 `setTrack(track)`：切曲时 loadTrack + 平滑过渡（淡出旧→载入→淡入新）。energy 逻辑不动。 |
| `src/daemon.js` | 实例化 Jukebox，事件分发改为 `jukebox.onActivity*()`；提取 `context`（语言来自 cwd 探测 / 时段来自 `new Date()`）。 |
| `src/config.js` | 新增 `library`（曲库目录 `~/.cc-music/tracks/`）、`jukebox`（minTrackPlayMs / 选歌权重）、`provider`（v1 = "null"）配置。 |
| `src/music-controller.js` | 不改（已有 load/playLoop/setRate/setVolume）。 |
| `scripts/audio_player.swift` | 不改。 |

### 12. 数据与配置

曲库目录：`~/.cc-music/tracks/`，每曲一个音频文件 + 一份 `<id>.json` 元数据（或单一 `library.json` 索引）。v1 提供一个 `scripts/seed-library.js` 把现有 mp3 + 2–3 首本地氛围 loop 注册进库。

新增环境变量（沿用现有 `CODEX_MUSIC_*` 前缀）：
```
CODEX_MUSIC_LIBRARY_DIR        默认 ~/.cc-music/tracks
CODEX_MUSIC_PROVIDER           默认 null（v2: elevenlabs / mubert）
CODEX_MUSIC_JUKEBOX_MIN_PLAY_MS 默认 300000（5 分钟才考虑切歌）
CODEX_MUSIC_JUKEBOX_LANG_WEIGHT 默认 0.5
CODEX_MUSIC_JUKEBOX_TIME_WEIGHT 默认 0.3
CODEX_MUSIC_JUKEBOX_MOOD_WEIGHT 默认 0.2
```

### 13. 测试计划（沿用 node:test，目标 80%+）

- `tests/track-library.test.js`：scoreTrack 权重、pickTrack 避免连播、命不中返回 null。
- `tests/jukebox.test.js`：start 选歌、progress 透传 + 满足条件才切歌、低能量窗口才换、stop 淡出、命不中触发 generation（用 fake provider 断言被调用且不阻塞）。
- `tests/music-provider.test.js`：NullProvider 行为。
- 回归：现有 38 个测试全绿。
- 手动：`npm run daemon` + 真实 CC 任务，观察 debug log 出现 `jukebox-select` / `jukebox-switch`，听到切歌。

### 14. 落地阶段

| 阶段 | 内容 | 产出 |
|---|---|---|
| **P1** | track-library + provider stub + 单测 | 纯模块跑通，库可查可打分 |
| **P2** | jukebox + controller.setTrack + daemon 接线 | 真实跟随 coding 选歌/切歌 |
| **P3** | seed-library 脚本 + 几首本地 loop | 能听到完整效果 |
| **P4（v2）** | 接真实生成 API + prompt-builder + 红心反馈 | "生成时代"能力上线 |

### 15. 风险

| 风险 | 缓解 |
|---|---|
| 切歌打断心流 | 只在低能量/cooldown 窗口换，minPlayMs 保护 |
| 语言探测不准 | v1 用 cwd 文件后缀粗探测，[] 通用曲兜底 |
| 生成成本失控（v2） | "命不中才生成 + 入库复用"硬规则 |
| 生成 API 法律风险（v2） | 优先 ElevenLabs（全持牌），Suno 仅可选 |
| 本地无 loop 素材 | P3 先附 2–3 首 DMCA-free 氛围 loop |

---

## 16. 显示层（CLI 内附加显示）

让用户在 coding 时**看得到**"正在为你播放什么"，强化陪伴感。各 CLI 扩展位能力不同，必须用官方扩展点，不能改它们的界面。

### 16.1 各 CLI 能力（2026-06 实测）

| 目标 CLI | 能否 TUI 内附加显示 | 机制 |
|---|---|---|
| **Claude Code** | ✅ 可以 | 官方 `statusLine`：settings.json 配一个 command 脚本，CC 每 tick 把 JSON 喂 stdin，脚本 stdout 显示在底栏 |
| **Codex** | ⚠️ 暂不能（TUI 内） | `tui.status_line` 仅支持固定枚举内置项，不支持自定义命令输出（社区已提 issue 未实现） |

### 16.2 状态发布机制（关键：必须极快）

statusLine 脚本每秒被调多次，**绝不能走 socket 往返**。方案：daemon 在每个事件后把当前状态**原子写入一个小 JSON 文件**，脚本只读文件即时打印。

```
daemon.js（每次事件后）→ 原子写 /tmp/code-music-status.json
{
  "active": true,
  "studioState": "working",
  "track": { "title": "Croatia Rhapsody", "source": "local" },
  "energy": 0.62,
  "rate": 1.18,
  "updatedAt": 1750000000000
}
```

写入用"写临时文件 + rename"保证原子性，避免脚本读到半截。

### 16.3 Claude Code 显示（主路径）

新增 `scripts/statusline-cc.js`：读 status 文件，渲染紧凑一行。陈旧（`updatedAt` 超过阈值）或文件不存在 → 输出空/静默。

```
🎵 Croatia Rhapsody · working ▃▅▇ 1.18x
```
- 能量用 sparkline 块（▁▂▃▄▅▆▇）映射 energy 0~1
- idle/无 daemon 时不显示，不打扰
- 用户在 `~/.claude/settings.json` 加：
  `"statusLine": { "type": "command", "command": "node /path/scripts/statusline-cc.js" }`
- 由 `scripts/setup-hooks.sh` 顺带写入（与现有 hook 注册一致）

### 16.4 Codex / 通用兜底

Codex TUI 嵌不进，提供两个降级显示：
1. **终端标题**：daemon/独立进程写 `\033]0;🎵 ...\007`，显示在终端 tab 标题。
2. **`npm run status`（独立小窗）**：tail status 文件、刷新打印 now-playing，可单独开一个终端/分屏放着看。

### 16.5 对架构的增量

| 文件 | 改动 |
|---|---|
| `src/daemon.js` | 事件处理后调 `writeStatusFile(state)`（含当前 track，来自 jukebox） |
| `src/status-writer.js`（新增·纯+原子写） | `writeStatusFile(path, state)` 临时文件+rename |
| `scripts/statusline-cc.js`（新增） | 读文件→渲染一行（CC statusLine 用） |
| `scripts/status-watch.js`（新增） | tail 渲染（独立小窗/终端标题用） |
| `src/config.js` | 新增 `statusFilePath`（默认 `/tmp/code-music-status.json`）、`status.staleMs` |
| `scripts/setup-hooks.sh` | 可选写入 CC statusLine 配置 |

测试：`tests/status-writer.test.js`（原子写、字段完整）；`scripts/statusline-cc.js` 渲染函数抽成可单测纯函数（sparkline 映射、陈旧判定）。

### 16.6 阶段归属

显示层归入 **P2 之后、独立小阶段 P2.5**（jukebox 跑通有了真实 track 数据后再做显示），不阻塞核心选歌/切歌逻辑。

---

## 自审

- 复用现有 daemon/controller/Swift player，不重写架构（符合"小架构强体验"原则）。
- v1 明确不接真实生成 API、不做 UI/社区，scope 收敛。
- 单位经济学护栏（命不中才生成 + 复用）写进产品规则。
- 选歌/切歌/生成三决策由 Jukebox 单点负责，演奏由 controller 负责，职责清晰。
