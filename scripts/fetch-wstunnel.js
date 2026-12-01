'use strict';
// Downloads wstunnel (stealth mode) from the official GitHub release (github.com/erebe/wstunnel) before building the installer.
// The file is checked against the SHA-256 digest GitHub publishes for the release asset.
//   node scripts/fetch-wstunnel.js            -> Windows: vendor/wstunnel.exe
//   node scripts/fetch-wstunnel.js darwin     -> Mac: vendor/mac/wstunnel (universal, preko lipo)
// Ako fajl vec postoji, nista se ne preuzima.
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const crypto = require('crypto');

const target = process.argv[2] || process.platform;
const root = path.join(__dirname, '..');

function headers(url) {
  const h = { 'User-Agent': 'vpn-app-build', Accept: 'application/vnd.github+json' };
  // na GitHub Actions token sprecava ogranicenje API poziva za deljene IP adrese
  if (process.env.GITHUB_TOKEN && url.startsWith('https://api.github.com/')) h.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  return h;
}

/** Oznaka najnovijeg izdanja bez API-ja: github.com/.../releases/latest preusmerava na .../tag/vX.Y.Z */
function latestTagViaRedirect() {
  return new Promise((resolve, reject) => {
    https.get('https://github.com/erebe/wstunnel/releases/latest', { headers: { 'User-Agent': 'vpn-app-build' } }, (res) => {
      res.resume();
      const loc = res.headers.location || '';
      const m = loc.match(/\/tag\/(v[\w.\-]+)$/);
      m ? resolve(m[1]) : reject(new Error('Could not determine the latest wstunnel version'));
    }).on('error', reject);
  });
}

/** Podaci o izdanju: prvo GitHub API, a ako ne uspe, sastavi linkove po poznatoj semi imena. */
async function latestRelease() {
  try {
    return await get('https://api.github.com/repos/erebe/wstunnel/releases/latest', true);
  } catch (e) {
    console.warn('GitHub API: ' + e.message + ' - using direct download links');
    const tag = await latestTagViaRedirect();
    const ver = tag.replace(/^v/, '');
    const names = ['darwin_arm64', 'darwin_amd64', 'windows_amd64'].map((p) => `wstunnel_${ver}_${p}.tar.gz`);
    return {
      tag_name: tag,
      assets: names.map((n) => ({ name: n, browser_download_url: `https://github.com/erebe/wstunnel/releases/download/${tag}/${n}` })),
    };
  }
}

function get(url, asJson) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: headers(url) }, (res) => {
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
  const data = await get(asset.browser_download_url, false);
  // SHA-256 check against the digest GitHub publishes for every release file
  const sha = crypto.createHash('sha256').update(data).digest('hex');
  const want = String(asset.digest || '').replace(/^sha256:/, '').toLowerCase();
  if (want) {
    if (sha !== want) {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw new Error(`${asset.name}: SHA-256 mismatch (got ${sha}, GitHub says ${want}) - the download was not used`);
    }
    console.log(`${asset.name}: SHA-256 ${sha} matches GitHub`);
  } else {
    if (process.env.CI) throw new Error(`${asset.name}: GitHub did not return a SHA-256 digest, refusing to use an unverified file`);
    console.warn(`${asset.name}: could not verify (no digest from GitHub). SHA-256 ${sha} - compare it on the release page.`);
  }
  fs.writeFileSync(tgz, data);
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
  const release = await latestRelease();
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
  // na GitHub Actions (CI) neka build padne jasno, lokalno se nastavlja bez stealth moda
  process.exit(process.env.CI ? 1 : 0);
});
