#!/usr/bin/env node
'use strict';

const http = require('http');
const { spawn } = require('child_process');
const path = require('path');

const PORT = Number(process.env.DDO_PET_PORT || process.env.DDO_ORB_PORT || 27182);
const HOST = process.env.DDO_PET_TARGET || process.env.DDO_ORB_TARGET || '127.0.0.1';

function request(method, pathname, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: HOST,
      port: PORT,
      path: pathname,
      method,
      headers: payload ? {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      } : {}
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(data) }); }
        catch (_) { resolve({ status: res.statusCode, data }); }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function parseFlags(args) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        flags[k] = true;
      } else {
        flags[k] = next;
        i++;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function printHelp() {
  console.log(`
ddo-pet — Mate 10 Pro 赛博桌宠与伴生屏单向控制 CLI (默认端口 ${PORT})

用法:
  ddo-pet start                          启动本地局域网服务端 (端口 ${PORT})
  ddo-pet status                         查看服务运行状态与已连接设备数
  ddo-pet focus [文案]                   切换到专注态 (DEEP WORK)
  ddo-pet audio [歌名/文案]              切换到听歌律动态
  ddo-pet standby [文案]                 切换到待机纯时钟态
  ddo-pet away [文案]                    切换到暂离态
  ddo-pet sleep                          切换到夜间低功耗防烧屏休眠
  ddo-pet msg "<文案>" [--ttl 20] [--label "MAC // NOTE"] [--accent cyan|amber|emerald|coral|mono]
                                         推送临时短句 (默认 20s 自动恢复；--ttl 0 为常驻)
  ddo-pet reload                         推送 OTA 热更新，让手机端免重装立即刷新最新版本
  ddo-pet cue <动作名>                   触发桌宠指定动作/第四面墙剧本:
                                         glassKnock | tiltDigit | orbitDrift | orbClaim |
                                         strumTalk | quietCare | orbWalk | orbNap |
                                         leftClimb | wallKick | trampoline | floorNap | headpat | xmasSnow
  ddo-pet pulse                          触发外环单次信号脉冲波
  ddo-pet palette <cyanAmber|iceViolet|tactical|frostPine>   切换双色全息色系
  ddo-pet shape <auto|geodesic|gyro|lattice|tree>            切换或锁定 3D 核心形态
  ddo-pet theme <default|christmas>                          装配或卸载节日主题（如圣诞树 + 飘雪）
  ddo-pet reset                                              重置回默认待机态
`);
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    printHelp();
    return;
  }

  if (cmd === 'start') {
    const serverPath = path.resolve(__dirname, '..', 'server', 'index.js');
    const child = spawn(process.execPath, [serverPath], { stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code || 0));
    return;
  }

  const { pos, flags } = parseFlags(argv.slice(1));
  const textArg = pos.join(' ').trim() || undefined;

  try {
    let res;
    if (cmd === 'status') {
      res = await request('GET', '/api/state');
    } else if (['focus', 'audio', 'standby', 'away', 'sleep'].includes(cmd)) {
      res = await request('POST', '/api/state', {
        mode: cmd,
        ...(textArg ? { text: textArg } : {}),
        ...(flags.label ? { label: flags.label } : {}),
        ...(flags.accent ? { accent: flags.accent } : {}),
        ...(flags.intensity ? { intensity: Number(flags.intensity) } : {}),
        pulse: true
      });
    } else if (cmd === 'msg') {
      if (!textArg) {
        console.error('请提供要推送的文案，例如: ddo-pet msg "写完这段就休息" --ttl 60');
        process.exit(1);
      }
      res = await request('POST', '/api/state', {
        label: flags.label || 'MAC // DISPATCH',
        text: textArg,
        accent: flags.accent || 'cyan',
        ttl: flags.ttl !== undefined ? Number(flags.ttl) : 20,
        pulse: true
      });
    } else if (cmd === 'reload') {
      res = await request('POST', '/api/reload', {});
    } else if (cmd === 'cue') {
      const cueName = pos[0] || 'glassKnock';
      res = await request('POST', '/api/action', { cue: cueName, pulse: true });
    } else if (cmd === 'pulse') {
      res = await request('POST', '/api/action', { pulse: true });
    } else if (cmd === 'palette') {
      res = await request('POST', '/api/state', { palette: pos[0] || 'cyanAmber' });
    } else if (cmd === 'shape') {
      res = await request('POST', '/api/state', { coreShape: pos[0] || 'auto' });
    } else if (cmd === 'theme') {
      res = await request('POST', '/api/state', { theme: pos[0] || 'default', pulse: true });
    } else if (cmd === 'reset') {
      res = await request('POST', '/api/reset', {});
    } else {
      console.error(`未知命令: ${cmd}`);
      printHelp();
      process.exit(1);
    }

    if (res.status >= 200 && res.status < 300) {
      const d = res.data;
      const snap = d.snapshot;
      console.log(`✓ [${cmd}] 已送达 (在线设备: ${d.clients ?? 0})`);
      if (snap && snap.base) {
        console.log(`  mode=${snap.base.mode} | theme=${snap.base.theme || 'default'} | shape=${snap.base.coreShape} | palette=${snap.base.palette}`);
        console.log(`  text="${snap.overlay ? snap.overlay.text : snap.base.text}"`);
      }
    } else {
      console.error('✗ 请求失败:', res.data);
      process.exit(1);
    }
  } catch (err) {
    console.error(`✗ 无法连接到 ddo-pet 服务 (${HOST}:${PORT})，请先运行: ddo-pet start`);
    process.exit(1);
  }
}

main();
