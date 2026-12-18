'use strict';

const os = require('os');

/**
 * Find the best LAN IPv4 address for the Mac so Mate 10 Pro can connect easily.
 */
function getLanAddresses() {
  const ifaces = os.networkInterfaces();
  const list = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs) continue;
    for (const info of addrs) {
      if (info.family === 'IPv4' && !info.internal) {
        list.push({ name, address: info.address });
      }
    }
  }
  // Prefer Wi-Fi / Ethernet en0/en1 on macOS
  list.sort((a, b) => {
    const score = (n) => (n === 'en0' ? 0 : n.startsWith('en') ? 1 : 2);
    return score(a.name) - score(b.name);
  });
  return list;
}

function getPrimaryLanIp() {
  const list = getLanAddresses();
  return list.length > 0 ? list[0].address : '127.0.0.1';
}

module.exports = { getLanAddresses, getPrimaryLanIp };
