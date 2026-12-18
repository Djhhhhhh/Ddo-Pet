<h1 align="center">Ddo-Pet</h1>

<p align="center">
  <img src="header.svg" alt="Ddo-Pet — Turn an old smartphone into a minimal desk-setup display" width="100%" />
</p>

<p align="center">
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A518-blue" alt="Node ≥ 18">
  <img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/Android-7%2B%20%7C%2060fps-4FD1C5" alt="Android 7+ | 60fps">
</p>

<p align="center"><a href="../README.md">简体中文</a> · English</p>

> **Ddo-Pet** is an open-source, lightweight desk-setup display tool: use the built-in display and one-way LAN message push right out of the box, or customize styles, themes, and features freely via Vibe Coding with instant LAN hot reload.

---

## Live Hardware Demo (Huawei Mate 10 Pro)

<table>
  <tr>
    <td align="center" width="50%">
      <img src="demo-xmas.gif" alt="Christmas theme demo" width="100%" /><br/>
      <sub><b>Christmas Theme</b>: 3D wireframe tree + snow + Santa-hat NEKO-01</sub>
    </td>
    <td align="center" width="50%">
      <img src="demo-amber.gif" alt="Tactical amber demo" width="100%" /><br/>
      <sub><b>Default Amber Mode</b>: 3D core + one-way LAN message push</sub>
    </td>
  </tr>
</table>

## What It Actually Does

- **Minimal Desk-Setup Display**: Pure black OLED canvas with a crisp monospace clock, a rotating 3D wireframe centerpiece (sphere / gyro / lattice, or a pluggable Christmas tree + drifting snow), and a subtle wireframe cat (`NEKO-01`). Works offline too.
- **One-Way LAN Push (`:27182`)**: Push a short status message, switch themes, or trigger a cat action from your Mac via the Web console (`/admin`), CLI, or plain HTTP `POST`. Timed messages automatically revert to the default screen.
- **Zero Dependencies & Old-Phone Friendly**: Pure Node.js (`≥ 18`) with no `npm install`, tuned to run at 60fps on legacy chips (Kirin 970) with `±2px` OLED burn-in shift, plus an optional 49KB native Android wrapper with Wi-Fi OTA hot reload.

## Quick Start

```bash
git clone https://github.com/Djhhhhhh/Ddo-Pet.git
cd Ddo-Pet
npm start
```

- Mac Web Console: `http://localhost:27182/admin`
- Direct Phone Browser: `http://<YOUR_LAN_IP>:27182/`
- Optional native Android APK (requires JDK 17+ & Android SDK build-tools):

```bash
./android/build.sh
# Install dist/ddo-pet.apk once via http://<YOUR_LAN_IP>:27182/ddo-pet.apk
```

## CLI & Tests

```bash
npm test
./bin/ddo-pet.js msg "Time for a short break" --ttl 30 --accent cyan
./bin/ddo-pet.js theme christmas
./bin/ddo-pet.js cue glassKnock
./bin/ddo-pet.js reload
```

## How It Works

<p align="center">
  <img src="architecture.svg" alt="Ddo-Pet architecture" width="880" />
</p>

## License

[MIT](LICENSE) © 2026 Djhhhhhh
