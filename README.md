<h1 align="center">Ddo-Pet</h1>

<p align="center">
  <img src="docs/header.svg" alt="Ddo-Pet —— 零依赖局域网桌面伴生屏与赛博桌宠系统" width="100%" />
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A518-blue" alt="Node ≥ 18">
  <img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="零依赖">
  <img src="https://img.shields.io/badge/Android-7%2B%20%7C%2060fps-4FD1C5" alt="Android 7+ | 60fps">
</p>

<p align="center">简体中文 · <a href="docs/README.en.md">English</a></p>

> **Ddo-Pet** 是一套**零外部依赖的局域网桌面伴生屏与赛博桌宠系统**（Orbital Core × `NEKO-01`）：把闲置旧手机（面向 18:9 OLED，如华为 Mate 10 Pro）改造成桌面上安静克制的科幻线框终端与物理系桌宠屏，通过电脑端开放端口 `27182` 单向推送状态与短句，并内置局域网 **OTA 免重装热更新**。

---

## 为什么做它

桌面旁放一台闲置旧手机当副屏，传统做法往往要么太死板（静态翻页钟、日历卡片），要么太重太晃眼（花哨动效、老机掉帧发烫、还要折腾 App 更新或触发权限拦截）。`Ddo-Pet` 用极简三层结构解决这些问题：

- **电脑端（控制与推送层）**：零依赖 Node 服务端独占高位端口 `27182`（不与常见开发端口冲突），提供终端 CLI、Web 控制台与开放 HTTP API，可接入脚本、快捷指令或 AI Agent；
- **局域网单向通道（SSE + OTA）**：服务端通过 Server-Sent Events 单向推送状态与动作，监听 `client/` 文件变化自动广播热更新，彻底告别反复重装 APK；
- **旧手机端（显示与自主生态）**：45KB 纯原生 `Activity + WebView` 底包（仅申请两项基础网络权限），内建 60fps Canvas 渲染引擎与离线兜底能力，断网时也能安静自主运行。

核心设计保证：
- **老硬件满帧 60fps 优化**：零 `shadowBlur`、静态背景离屏烘焙、3D 线框零每帧 GC 分桶合批、时钟/换行文本缓存、极坐标与声纹查表，专为麒麟 970 等老芯片调优；
- **OLED 防烧屏与夜间护眼**：每 5 分钟 `±2px` 无感像素偏移、昼夜自适应亮度衰减、手动 `sleep` 低功耗休眠模式；
- **临时消息不破坏基底态**：`Base Mode + TTL Overlay` 双层状态栈，推一句定时短句到期自动广播恢复原基底状态，不受跨设备时钟偏差影响；
- **局域网 OTA 原子热更新**：首次装完底包后，后续修改动效、台词或界面，手机端 50ms 内静默拉取并落盘替换，离线重启依旧保留最新版本。

## 快速开始

**前置要求**：Node.js ≥ 18（零运行时依赖，无需 `npm install`）；电脑与旧手机处于同一局域网。

### 1. 克隆并启动服务端

```bash
git clone https://github.com/Djhhhhhh/Ddo-Pet.git
cd Ddo-Pet
npm start
# 或 ./bin/ddo-pet.js start
```

启动后控制台会打印本机局域网地址：
- **电脑端 Web 控制台**：`http://localhost:27182/admin`
- **浏览器全屏直连预览**：`http://<本机局域网IP>:27182/`
- **手机端 APK 下载地址**：`http://<本机局域网IP>:27182/ddo-pet.apk`（构建后可用）

### 2. 在旧手机上运行

- **方式 A（推荐，原生全屏沉浸 + 自动重连 + OTA 热更）**：在本地构建一次纯净签名 APK（需 JDK 17+ 与 Android SDK `build-tools` / `platforms`）：

  ```bash
  ./android/build.sh
  ```

  打包脚本会自动探测当前电脑的局域网 IP 写入底包（无需手动填地址），生成 `dist/ddo-pet.apk`（约 45KB）。手机浏览器打开 `http://<本机局域网IP>:27182/ddo-pet.apk` 安装一次即可开箱直连。
- **方式 B（零安装，浏览器全屏）**：手机浏览器直接访问 `http://<本机局域网IP>:27182/` 并添加到主屏幕即可。

> 如日后更换 Wi-Fi 导致电脑 IP 变化，**连点手机屏幕左上角 3 下**即可唤出深色地址面板修改。

## 视觉设计与桌宠交互

画面采用 18:9 横屏双区构图，彻底摒弃日历、翻页钟与高饱和霓虹炫光：

- **左侧 · 3D 轨道核心（Orbital Core）**：测地线球体（`geodesic`）、三轴陀螺环（`gyro`）、晶体晶格（`lattice`）每 60 秒自动丝滑交叉形态变换，支持冰青×琥珀 / 冷铂×霓紫 / 战术琥珀 / 松霜×香槟金四套克制色系；
- **可装配节日主题（Pluggable Themes）**：支持在控制台或 CLI 一键装配/卸载 **`christmas` 圣诞主题**——核心无缝切换为 4 层全息线框 **3D 圣诞树**（带香槟金树干基座、星芒与微光彩灯）、全屏 60fps 物理交互**随机飘雪**、`NEKO-01` 专属几何线框**圣诞帽**与 `xmasSnow` 接雪彩蛋；
- **右侧 · 建筑感时钟与双轨弹性声纹**：独立逐字渲染的等宽数字时钟（支持被小猫戳歪后系统自动扶正）、高可读终端读数区（9 秒打字机停留 + 进度条）与物理弹性声纹线；
- **赛博桌宠 `NEKO-01`**：
  - **连续路由与牛顿抛物线物理**：零瞬移、零滑步，支持绕 3D 球环小王子式漫步、左墙攀爬跃球、右墙三角蹬墙跳、声纹蹦床跳与落地挤压缓冲；
  - **原地微动作与第四面墙**：原地踩奶、理毛打哈欠、歪头、伸懒腰、球顶占领睡觉，以及**隔屏轻敲玻璃**、**戳歪时钟扶正**、**扒拉核心漂移**、**拨声纹吐槽**等第四面墙彩蛋；
  - **本地直触交互**：直接轻点手机屏幕上的小猫可触发本地摸头踩奶，轻点底轨空白处小猫会走过去好奇张望。

## 系统架构

<p align="center">
  <img src="docs/architecture.svg" alt="Ddo-Pet 系统架构图" width="880" />
</p>

三层边界：**控制触发层**（`bin/ddo-pet.js` CLI / `client/admin.html` / 开放 HTTP 接口）→ **局域网运行中枢**（`server/state.js` 双层状态与自动过期、`server/index.js` SSE 单向推送与 `fs.watch` OTA 广播）→ **OLED 伴生屏端**（`android/` 45KB 原生壳负责持久化 SSE 与原子热更落盘，`client/engine.js` 负责 60fps 渲染与离线自主运行）。

## 命令与 API 参考

日常操作可直接在 `http://localhost:27182/admin` 点选，或通过 CLI / HTTP API 接入你的脚本与工作流。

<details>
<summary>展开查看完整 CLI 命令清单（15 个命令）</summary>

| 命令 | 作用 |
|---|---|
| `ddo-pet start` | 启动本地局域网服务端（默认监听 `0.0.0.0:27182`，支持 `DDO_PET_PORT` 覆盖） |
| `ddo-pet status` | 查看当前基底态、临时消息与在线手机数量 |
| `ddo-pet focus [文案]` | 切换至专注态（`LINK // ACTIVE`） |
| `ddo-pet audio [文案]` | 切换至听歌律动态（`AUDIO // STREAM`） |
| `ddo-pet standby [文案]` | 切换至待机态（`LINK // STANDBY`） |
| `ddo-pet away [文案]` | 切换至暂离态（`HOST // AWAY`） |
| `ddo-pet sleep` | 切换至夜间低功耗防烧屏休眠态 |
| `ddo-pet msg "<文案>" [--ttl 20]` | 推送临时短句（默认 20 秒后自动恢复基底态；`--ttl 0` 为常驻覆盖） |
| `ddo-pet cue <动作名>` | 远程触发指定动作 / 第四面墙剧本（`glassKnock` / `tiltDigit` / `orbitDrift` / `orbClaim` / `strumTalk` / `quietCare` / `orbWalk` / `wallKick` / `trampoline` / `leftClimb` / `knead` / `groomYawn` / `stretch` / `floorNap` / `headpat` / `xmasSnow`） |
| `ddo-pet pulse` | 触发轨道外环单次信号脉冲波 |
| `ddo-pet theme <主题>` | 一键装配或卸载节日主题（`default` / `christmas`：3D 线框圣诞树 + 飘雪 + 圣诞帽） |
| `ddo-pet palette <色系>` | 切换双色全息色系（`cyanAmber` / `iceViolet` / `tactical` / `frostPine`） |
| `ddo-pet shape <形态>` | 切换或锁定 3D 核心形态（`auto` / `geodesic` / `gyro` / `lattice` / `tree`） |
| `ddo-pet reload` | 手动向所有在线手机推送一次 OTA 热更新 |
| `ddo-pet reset` | 清除覆盖并重置回默认待机态 |

</details>

<details>
<summary>展开查看开放 HTTP API 清单（端口 27182）</summary>

| 接口 | 说明 |
|---|---|
| `GET /events` | SSE 单向事件流（`init` / `state` / `action` / `client_update` + 20s 心跳） |
| `GET /api/health` | 健康检查、本机局域网 IP、在线设备数与当前 `clientHash` |
| `GET /api/state` | 读取完整状态快照（基底态 + 当前临时消息剩余时长） |
| `POST /api/state` | 更新模式、色系、3D 形态、波动烈度，或推送带 `ttl` 的临时消息 |
| `POST /api/action` | 触发指定桌宠动作 `cue` 或单次脉冲 `pulse` |
| `POST /api/reload` | 强制向所有在线手机广播 OTA 热更新 |
| `POST /api/reset` | 重置回默认待机态 |

```bash
# 示例：推送 30 秒临时提醒并触发轻敲玻璃
curl -X POST http://127.0.0.1:27182/api/state \
  -H "Content-Type: application/json" \
  -d '{"label":"MAC // NOTE","text":"写完这段记得起来喝口水","ttl":30,"accent":"cyan","cue":"glassKnock"}'
```

</details>

## 项目结构与开发

| 路径 | 内容 |
|---|---|
| [server/index.js](server/index.js) | 零依赖 HTTP + SSE 服务端、静态托管与 `fs.watch` OTA 广播 |
| [server/state.js](server/state.js) | `PetStateStore` 双层状态管理、TTL 自动过期定时器与恢复机制 |
| [server/network.js](server/network.js) | 局域网主 IP 自动探测工具 |
| [bin/ddo-pet.js](bin/ddo-pet.js) | 零依赖命令行客户端 |
| [client/engine.js](client/engine.js) | 60fps Canvas 渲染引擎（3D 线框核心 + 时钟 + 声纹 + `NEKO-01` 物理与第四面墙） |
| [client/admin.html](client/admin.html) | Mac 端局域网控制面板 |
| [android/src/cn/ddoai/pet/MainActivity.java](android/src/cn/ddoai/pet/MainActivity.java) | 纯原生 Android 壳（Java 原生 SSE 线程 + 原子 OTA 热更新引擎） |
| [android/build.sh](android/build.sh) | 免 Gradle 纯 `aapt2 + javac + d8 + apksigner` 自动化打包脚本 |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | 版本演进记录 |

**本地验证与打包**：

```bash
npm test            # 运行状态机与 TTL 过期单测
npm start           # 启动局域网服务端（修改 client/ 自动热推至手机）
npm run build:apk   # 重新编译签名 Android 底包（输出至 dist/ddo-pet.apk）
```

## 许可证

[MIT](LICENSE) © 2026 Djhhhhhh
