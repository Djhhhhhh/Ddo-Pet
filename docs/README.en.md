<h1 align="center">Ddo-Pet</h1>

<p align="center">
  <img src="header.svg" alt="Ddo-Pet — Zero-dependency LAN desk companion and cyber desk pet" width="100%" />
</p>

<p align="center">
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A518-blue" alt="Node ≥ 18">
  <img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/Android-7%2B%20%7C%2060fps-4FD1C5" alt="Android 7+ | 60fps">
</p>

<p align="center"><a href="../README.md">简体中文</a> · English</p>

> **Ddo-Pet** is a **zero-dependency LAN desk companion display and cyber desk pet** (`Orbital Core × NEKO-01`). It repurposes an old 18:9 OLED smartphone (designed around Huawei Mate 10 Pro) into a calm, architectural wireframe companion screen with one-way Mac push over port `27182` and built-in **Wi-Fi OTA hot updates** so you never have to reinstall the APK for UI changes.

---

## Highlights

- **Zero Runtime Dependencies**: Pure Node.js (`≥ 18`) HTTP + SSE server, CLI, Web admin console, and self-contained Canvas engine — no `npm install` required.
- **Locked 60fps on Legacy Hardware**: Zero `shadowBlur`, offscreen static substrate, batched zero-GC 3D wireframe projection, cached clock/text metrics, and precomputed LUTs tuned for Kirin 970.
- **One-Time 45KB Native APK + Live OTA**: Native Android `Activity + WebView` with a dedicated Java SSE thread, only `INTERNET` and `ACCESS_NETWORK_STATE` permissions, and atomic file-based OTA sync whenever `client/` files change on Mac.
- **Base Mode + TTL Overlay**: Pushing a timed message displays a typewriter countdown without overwriting your base mode (`FOCUS` / `AUDIO` / `STANDBY` / `AWAY` / `SLEEP`), automatically restoring once expired (clock-skew-safe).
- **NEKO-01 Physics Pet & 4th-Wall Cues**: Newtonian ballistic jumps, continuous zero-teleport routing, orbital-ring walking, wall kicks, trampoline bounces, OLED `±2px` burn-in shift, local touch headpats, and offline autonomous mode.
- **Pluggable Seasonal Themes**: Mount or unmount the `christmas` theme in one click from the console or CLI — morphing the core into a 3D holographic wireframe Christmas tree (with champagne-gold trunk/pedestal, 8-point star, and twinkling jewel nodes), adding interactive 60fps drifting snowflakes, a geometric wireframe Santa hat on `NEKO-01`, and the `xmasSnow` cue.

## Quick Start

```bash
git clone https://github.com/Djhhhhhh/Ddo-Pet.git
cd Ddo-Pet
npm start
```

- Web Console: `http://localhost:27182/admin`
- Direct Browser Display: `http://<YOUR_LAN_IP>:27182/`
- Build signed native Android APK (requires JDK 17+ and Android SDK build-tools):

```bash
./android/build.sh
# Install dist/ddo-pet.apk once via http://<YOUR_LAN_IP>:27182/ddo-pet.apk
```

After the initial APK install, any edits to `client/index.html` or `client/engine.js` are pushed automatically to connected phones over LAN (or manually via `ddo-pet reload`).

## CLI & Tests

```bash
npm test
./bin/ddo-pet.js focus "STATUS: DEEP WORK"
./bin/ddo-pet.js msg "Time for a short break" --ttl 30 --accent cyan
./bin/ddo-pet.js cue glassKnock
./bin/ddo-pet.js theme christmas
./bin/ddo-pet.js reload
```

## Architecture

<p align="center">
  <img src="architecture.svg" alt="Ddo-Pet architecture" width="880" />
</p>

## License

[MIT](LICENSE) © 2026 Djhhhhhh
