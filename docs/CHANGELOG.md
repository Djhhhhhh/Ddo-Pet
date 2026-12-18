# Changelog

## v1.0.4 (2026-12-18)
- **局域网 OTA 免重装热更新**：服务端新增 `fs.watch` 自动哈希监听与 `POST /api/reload`；Android 原生壳新增原子下载落盘热更引擎（`files/www/`），改完客户端无需重装 APK。
- 新增 `ddo-orb reload` CLI 命令与控制台一键「热更新手机端 ↻」按钮。
- 完善开源仓库结构：新增 Ddo 系列风格 SVG 头图与架构图、中英双语 README、MIT License 与状态机单测。

## v1.0.3 (2026-12-18)
- 修复推送临时消息覆盖基底状态及反复重复的问题：控制台与 CLI 默认改为 20 秒临时消息（`TTL Overlay`），到期由服务端定时自动广播恢复基底态。
- 临时消息剩余时长改为相对 `remainingMs`，彻底消除手机与电脑时钟差带来的过期偏差；消息展示期间抑制小猫自主台词打断。

## v1.0.2 (2026-12-18)
- 打包脚本 `android/build.sh` 自动探测当前电脑局域网 IP 写入 `BuildConfig.DEFAULT_HOST`，实现安装即直连。
- 移除活跃与小憩态的 32ms/80ms 强制跳帧，升级为锁满 **60fps VSync** 渲染，并新增时钟/换行缓存与极坐标/声纹 LUT 查表优化。

## v1.0.1 (2026-12-18)
- Android 端改用原生 Java `HttpURLConnection` SSE 长连接线程，解决部分旧版 WebView `file://` 页面访问局域网 `EventSource` 受限的问题。

## v1.0.0 (2026-12-18)
- 首个完整版本发布：零依赖 Node 服务端（端口 `27182`）、CLI、Web 控制台、Orbital Core × `NEKO-01` 物理桌宠引擎与免 Gradle 原生 Android 打包链。
