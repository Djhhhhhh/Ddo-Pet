<h1 align="center">Ddo-Pet</h1>

<p align="center">
  <img src="docs/header.svg" alt="Ddo-Pet —— 用旧手机做一块极简桌搭屏" width="100%" />
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A518-blue" alt="Node ≥ 18">
  <img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="零依赖">
  <img src="https://img.shields.io/badge/Android-7%2B%20%7C%2060fps-4FD1C5" alt="Android 7+ | 60fps">
</p>

<p align="center">简体中文 · <a href="docs/README.en.md">English</a></p>

> **Ddo-Pet** 是一款开源轻量的桌搭展示工具：可以直接使用内置的桌搭画面与电脑单向推送能力，也可以拉下代码做二次 Vibe Coding，按自己的喜好自由定制样式、主题与展示能力。

---

## 实机效果（Mate 10 Pro 实拍）

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/demo-xmas.gif" alt="圣诞主题实机演示：3D 线框圣诞树 + 飘雪 + 戴圣诞帽小猫" width="100%" /><br/>
      <sub><b>圣诞主题装配</b>：3D 线框圣诞树 + 飘雪 + 戴帽 NEKO-01</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/demo-amber.gif" alt="暗夜战术琥珀实机演示：3D 核心 + 电脑单向消息推送" width="100%" /><br/>
      <sub><b>常规战术琥珀态</b>：3D 核心 + 电脑单向消息推送</sub>
    </td>
  </tr>
</table>

## 核心能力

- **开箱即用的桌搭画面**：纯黑 OLED 底色、极简数字时钟、左侧自转的 3D 线框图形（球体/陀螺环/晶格，可一键切换圣诞树 + 飘雪）与线框小猫 `NEKO-01`，断网也能离线运行。
- **电脑单向推送通道**：电脑在局域网开放本地 `27182` 端口，通过网页控制台、命令行或 HTTP 请求，把消息、状态、主题切换或动作单向推到手机；临时消息到期自动恢复原画面。
- **支持二次 Vibe Coding 定制**：展示层是零构建、零外部依赖的纯前端代码（`client/`），修改后通过局域网热更新即时生效，无需反复重装 App，很适合直接配合 AI 定制自己的主题、样式与能力。
- **针对旧手机的轻量优化**：零外部 npm 依赖、60fps 流畅渲染、每 5 分钟 `±2px` 防烧屏微移；提供 49KB 极简安卓安装包（仅申请网络权限），装一次即可长期自动热更新。

## 快速开始

**前置要求**：Node.js ≥ 18；电脑和旧手机连在同一个 Wi-Fi 下。

### 1. 启动电脑端服务

```bash
git clone https://github.com/Djhhhhhh/Ddo-Pet.git
cd Ddo-Pet
npm start
```

启动后打开：
- **电脑控制台**：`http://localhost:27182/admin`（发消息、切状态、换圣诞主题、点小猫动作）
- **手机浏览器直接打开**：`http://<电脑局域网IP>:27182/`（零安装，全屏即用）

### 2. 如果想装成全屏常亮 App（可选）

本地有 JDK 17+ 和 Android SDK `build-tools` / `platforms` 时，一条命令即可打出自动写入当前电脑 IP 的离线签名 APK：

```bash
./android/build.sh
```

手机浏览器访问 `http://<电脑局域网IP>:27182/ddo-pet.apk` 安装一次即可自动连上电脑。日后更换 Wi-Fi 导致 IP 变化时，**连点手机屏幕左上角 3 下**即可修改地址。

## 画面内容与可切换主题

- **常规桌搭态**：左侧 3D 线框几何体（60 秒自动切换测地线球 / 陀螺环 / 晶格），右侧等宽数字时钟、状态短句和弹性声纹线；
- **圣诞主题装配**：在控制台一键开启 `christmas` 主题，左侧切换为 3D 线框圣诞树（带香槟金底座与星芒），全屏加入轻柔飘雪，小猫戴上极简线框圣诞帽；随时可一键卸回默认样式；
- **基础触屏彩蛋**：点手机屏幕上的小猫会触发本地摸头踩奶，点底轨空白处小猫会走过去看。

## 工作方式

<p align="center">
  <img src="docs/architecture.svg" alt="Ddo-Pet 工作方式示意图" width="880" />
</p>

整体非常直接：**电脑端发 HTTP 请求**（CLI / `/admin` 网页 / 任意脚本）→ **本地 27182 服务通过 SSE 单向推给手机** → **手机端 Canvas 直接渲染**（改 `client/` 代码时服务端通过 `fs.watch` 自动推送热更新）。

## 常用命令与 HTTP 接口

平时直接在 `http://localhost:27182/admin` 点选就行；如果要接入自己的脚本、快捷指令或自动化流程，可以用 CLI 或 HTTP 接口。

<details>
<summary>展开查看 CLI 命令清单</summary>

| 命令 | 作用 |
|---|---|
| `ddo-pet start` | 启动局域网服务端（默认端口 `27182`，可用 `DDO_PET_PORT` 修改） |
| `ddo-pet status` | 查看当前显示状态与在线手机数量 |
| `ddo-pet msg "<文案>" [--ttl 20]` | 推一句临时消息（默认 20 秒后自动恢复；`--ttl 0` 为常驻） |
| `ddo-pet focus / audio / standby / away / sleep` | 切换展示的默认状态文案与呼吸幅度 |
| `ddo-pet theme <default\|christmas>` | 开启或关闭圣诞主题（3D 圣诞树 + 飘雪 + 圣诞帽） |
| `ddo-pet palette <cyanAmber\|iceViolet\|tactical\|frostPine>` | 切换配色方案 |
| `ddo-pet shape <auto\|geodesic\|gyro\|lattice\|tree>` | 切换或固定左侧 3D 图形 |
| `ddo-pet cue <动作名>` | 触发小猫动作（`glassKnock` / `tiltDigit` / `orbitDrift` / `orbClaim` / `strumTalk` / `quietCare` / `orbWalk` / `wallKick` / `trampoline` / `leftClimb` / `knead` / `groomYawn` / `stretch` / `floorNap` / `headpat` / `xmasSnow`） |
| `ddo-pet pulse` | 触发一次外环光圈脉冲 |
| `ddo-pet reload` | 手动推送一次手机端热更新 |
| `ddo-pet reset` | 重置回默认待机态 |

</details>

<details>
<summary>展开查看 HTTP 接口（端口 27182）</summary>

| 接口 | 说明 |
|---|---|
| `GET /events` | 手机端使用的 SSE 单向事件流 |
| `GET /api/state` | 读取当前展示状态与在线设备数 |
| `POST /api/state` | 推送消息、切模式、切主题/色系/形态 |
| `POST /api/action` | 触发小猫动作 `cue` 或单次脉冲 `pulse` |
| `POST /api/reload` | 推送一次手机端热更新 |
| `POST /api/reset` | 重置回默认待机态 |

```bash
# 示例：往手机桌搭屏推一句 30 秒的临时提醒
curl -X POST http://127.0.0.1:27182/api/state \
  -H "Content-Type: application/json" \
  -d '{"label":"MAC // NOTE","text":"写完这段记得起来喝口水","ttl":30,"accent":"cyan"}'
```

</details>

## 目录结构与测试

| 路径 | 说明 |
|---|---|
| [server/index.js](server/index.js) | 本地 HTTP + SSE 服务端、静态托管与热更新监听 |
| [server/state.js](server/state.js) | 基底状态与定时临时消息管理 |
| [bin/ddo-pet.js](bin/ddo-pet.js) | 命令行推送工具 |
| [client/engine.js](client/engine.js) | 60fps Canvas 渲染引擎（时钟 + 3D 图形 + 飘雪 + 小猫） |
| [client/admin.html](client/admin.html) | 电脑端控制网页 |
| [android/src/cn/ddoai/pet/MainActivity.java](android/src/cn/ddoai/pet/MainActivity.java) | 49KB 原生安卓壳（Java SSE + 本地热更新落盘） |
| [android/build.sh](android/build.sh) | 免 Gradle 打包脚本 |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | 更新记录 |

```bash
npm test            # 运行状态与定时过期单测
npm start           # 启动局域网服务
npm run build:apk   # 重新打包签名 APK（输出至 dist/ddo-pet.apk）
```

## 许可证

[MIT](LICENSE) © 2026 Djhhhhhh
