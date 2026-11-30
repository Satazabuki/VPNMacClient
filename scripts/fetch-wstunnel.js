'use strict';
// Preuzima wstunnel (stealth mod) sa zvanicnog GitHub izdanja pre pravljenja installera.
//   node scripts/fetch-wstunnel.js            -> Windows: vendor/wstunnel.exe
//   node scripts/fetch-wstunnel.js darwin     -> Mac: vendor/mac/wstunnel (universal, preko lipo)
// Ako fajl vec postoji, nista se ne preuzima.
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const target = process.argv[2] || process.platform;
const root = path.join(__dirname, '..');

function get(url, asJson) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'xtreamservers-vpn-build', Accept: 'application/vnd.github+json' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(get(res.headers.location, asJson));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve(asJson ? JSON.parse(buf.toString('utf8')) : buf);
      });
    }).on('error', reject);
  });
}

async function download(release, suffix, outFile) {
  const asset = release.assets.find((a) => a.name.endsWith(suffix));
  if (!asset) throw new Error(`No wstunnel asset ending with ${suffix} in ${release.tag_name}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wst-'));
  const tgz = path.join(tmp, 'w.tar.gz');
  fs.writeFileSync(tgz, await get(asset.browser_download_url, false));
  execFileSync('tar', ['-xzf', tgz, '-C', tmp]); // Windows 10+ i macOS imaju tar
  const exe = fs.readdirSync(tmp).find((f) => f === 'wstunnel' || f === 'wstunnel.exe');
  if (!exe) throw new Error('wstunnel binary not found in ' + asset.name);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.copyFileSync(path.join(tmp, exe), outFile);
  fs.chmodSync(outFile, 0o755);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`wstunnel ${release.tag_name} -> ${path.relative(root, outFile)}`);
}

(async () => {
  const out = target === 'darwin' ? path.join(root, 'vendor', 'mac', 'wstunnel') : path.join(root, 'vendor', 'wstunnel.exe');
  if (fs.existsSync(out)) {
    console.log('wstunnel already present: ' + path.relative(root, out));
    return;
  }
  const release = await get('https://api.github.com/repos/erebe/wstunnel/releases/latest', true);
  if (target === 'darwin') {
    const a = out + '-arm64';
    const b = out + '-amd64';
    await download(release, '_darwin_arm64.tar.gz', a);
    await download(release, '_darwin_amd64.tar.gz', b);
    execFileSync('lipo', ['-create', '-output', out, a, b]);
    fs.rmSync(a);
    fs.rmSync(b);
  } else {
    await download(release, '_windows_amd64.tar.gz', out);
  }
})().catch((e) => {
  console.error('Could not download wstunnel: ' + e.message);
  console.error('Stealth mode will be unavailable in this build.');
  process.exit(0); // build se nastavlja i bez stealth moda
});
