import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import * as esbuild from 'esbuild';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(SCRIPT_DIR, '..');
const args = process.argv.slice(2);
const isTapTap = args[0] === '--taptap';

if ((isTapTap && args.length !== 3) || (!isTapTap && args.length !== 0)) {
  throw new Error('Usage: node scripts/build_web_release.mjs [--taptap STAGED_SOURCE NEW_OUTPUT]');
}

const ROOT = isTapTap ? path.resolve(args[1]) : REPO;
const OUT_DIR = isTapTap ? path.resolve(args[2]) : path.join(REPO, 'dist', 'web');
const INDEX_PATH = path.join(ROOT, 'index.html');
const CSS_PATH = path.join(ROOT, 'css', 'main.css');
const STAR_MAP_PATH = path.join(ROOT, 'src', 'ui', 'star-map-frame.html');
const STAR_MAP_ATLAS_PATH = path.join(ROOT, 'src', 'ui', 'star-map-atlases.js');
const ASSETS_PATH = path.join(ROOT, 'assets');
const ASSET_EXCLUDES = [
  rel => rel === 'assets/store' || rel.startsWith('assets/store/'),
  rel => rel.startsWith('assets/backgrounds/breakthrough/engraved-'),
  rel => rel.split('/').some(part => part.startsWith('.') || part === '__MACOSX'),
  rel => rel.endsWith('/Thumbs.db') || rel === 'Thumbs.db'
];

function assertSource() {
  for (const required of [INDEX_PATH, CSS_PATH, STAR_MAP_PATH, STAR_MAP_ATLAS_PATH, ASSETS_PATH, path.join(ROOT, 'src', 'config.js')]) {
    if (!fs.existsSync(required)) throw new Error('Missing release input: ' + required);
  }
  if (!fs.statSync(INDEX_PATH).isFile() || !fs.statSync(CSS_PATH).isFile()) {
    throw new Error('Release inputs index.html and css/main.css must be files');
  }
  if (!fs.statSync(ASSETS_PATH).isDirectory()) throw new Error('assets must be a directory');
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

function hashFile(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
}

function versioned(buildRoot, rel) {
  return rel + '?v=' + hashFile(path.join(buildRoot, rel));
}

function copyAssets(srcDir, dstDir, sourceArt) {
  let files = 0;
  let bytes = 0;

  function walk(src, dst) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const source = path.join(src, entry.name);
      const rel = path.relative(ROOT, source).replace(/\\/g, '/');
      if (sourceArt.has(rel) || ASSET_EXCLUDES.some(exclude => exclude(rel))) continue;
      if (entry.isSymbolicLink()) continue;
      const target = path.join(dst, entry.name);
      if (entry.isDirectory()) {
        walk(source, target);
      } else if (entry.isFile()) {
        fs.copyFileSync(source, target);
        files++;
        bytes += fs.statSync(target).size;
      }
    }
  }

  walk(srcDir, dstDir);
  return { files, bytes };
}

function readScriptList(indexHtml) {
  const matches = [...indexHtml.matchAll(/<script\s+src="([^"]+)"\s*><\/script>/g)];
  const paths = matches.map(match => match[1].split('?', 1)[0]).filter(rel => rel !== 'src/ai-player.js');
  if (!paths.length) throw new Error('Could not find the ordered classic script list in index.html');

  for (const rel of paths) {
    if (path.isAbsolute(rel) || rel.includes('\\') || rel.split('/').includes('..')) {
      throw new Error('Unsupported script path in index.html: ' + rel);
    }
    const full = path.resolve(ROOT, rel);
    if (!isInside(ROOT, full) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new Error('Missing or unsafe script referenced in index.html: ' + rel);
    }
  }
  return { matches, paths };
}

function replaceLocaleLoader(indexHtml, buildRoot) {
  const localeLoad = /document\.write\([\s\S]*?\);/g;
  const matches = [...indexHtml.matchAll(localeLoad)];
  if (matches.length !== 1 || !/src\/locales\/zh-CN\.js/.test(matches[0][0]) || !/src\/i18n\.js/.test(matches[0][0])) {
    throw new Error('Expected one dynamic locale loader for zh-CN and src/i18n.js in index.html');
  }

  const localeMarkup = '<script src="' + versioned(buildRoot, 'locales/zh-CN.min.js') + '"><\\/script>' +
    '<script src="' + versioned(buildRoot, 'locales/i18n.min.js') + '"><\\/script>';
  return indexHtml.replace(localeLoad, () => "document.write('" + localeMarkup + "');");
}

function countFiles(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFiles(file);
    else if (entry.isFile()) count++;
  }
  return count;
}

function fmtKB(bytes) {
  return (bytes / 1024).toFixed(1) + ' KB';
}

async function build(buildRoot) {
  const indexHtml = fs.readFileSync(INDEX_PATH, 'utf8');
  const { matches: scriptMatches, paths: scriptPaths } = readScriptList(indexHtml);
  fs.mkdirSync(path.join(buildRoot, 'css'), { recursive: true });
  fs.mkdirSync(path.join(buildRoot, 'locales'), { recursive: true });
  fs.mkdirSync(path.join(buildRoot, 'src', 'ui'), { recursive: true });

  const sources = scriptPaths.map(rel => '/* === ' + rel + ' === */\n' + fs.readFileSync(path.join(ROOT, rel), 'utf8') + '\n;');
  const combinedJs = sources.join('\n');
  const jsResult = await esbuild.transform(combinedJs, {
    loader: 'js', minify: true, target: ['es2020'], charset: 'utf8'
  });
  fs.writeFileSync(path.join(buildRoot, 'app.min.js'), jsResult.code, 'utf8');

  const cssOut = path.join(buildRoot, 'css', 'app.min.css');
  await esbuild.build({
    entryPoints: [CSS_PATH], bundle: true, minify: true, outfile: cssOut,
    charset: 'utf8', external: ['../assets/*', 'assets/*', './assets/*']
  });

  // Web and TapTap are Simplified-Chinese builds. Electron ships its own locale bundles.
  for (const [srcRel, dstRel] of [
    ['src/locales/zh-CN.js', 'locales/zh-CN.min.js'],
    ['src/i18n.js', 'locales/i18n.min.js']
  ]) {
    const source = path.join(ROOT, srcRel);
    if (!fs.existsSync(source)) throw new Error('Missing locale runtime input: ' + srcRel);
    const result = await esbuild.transform(fs.readFileSync(source, 'utf8'), {
      loader: 'js', minify: true, target: ['es2020'], charset: 'utf8'
    });
    fs.writeFileSync(path.join(buildRoot, dstRel), result.code, 'utf8');
  }

  fs.copyFileSync(STAR_MAP_PATH, path.join(buildRoot, 'src', 'ui', 'star-map-frame.html'));
  fs.copyFileSync(STAR_MAP_ATLAS_PATH, path.join(buildRoot, 'src', 'ui', 'star-map-atlases.js'));
  // Platform uploads retain their full-size PNGs in the repository. Ship the in-game badge
  // whenever no other runtime reference needs the original.
  const sourceArt = new Set();
  const releaseText = combinedJs + indexHtml + fs.readFileSync(cssOut, 'utf8');
  for (const [badge] of combinedJs.matchAll(/assets\/(?:achievements|challenges)\/[\w-]+-badge\.webp/g)) {
    if (!fs.existsSync(path.join(ROOT, badge))) throw new Error('Missing badge: ' + badge);
    const original = badge.replace(/-badge\.webp$/, '.png');
    if (!releaseText.includes(original)) sourceArt.add(original);
  }
  const assetStats = copyAssets(ASSETS_PATH, path.join(buildRoot, 'assets'), sourceArt);

  let outputHtml = replaceLocaleLoader(indexHtml, buildRoot);
  const cssRef = /href="css\/main\.css(?:\?v=[^"]*)?"/g;
  const cssMatches = [...outputHtml.matchAll(cssRef)];
  if (cssMatches.length !== 1) throw new Error('Expected exactly one css/main.css link in index.html');
  outputHtml = outputHtml.replace(cssRef, () => 'href="' + versioned(buildRoot, 'css/app.min.css') + '"');

  let replacedScripts = 0;
  outputHtml = outputHtml.replace(/<script\s+src="[^"]+"\s*><\/script>\s*/g, () => {
    replacedScripts++;
    return replacedScripts === 1
      ? '<script src="' + versioned(buildRoot, 'app.min.js') + '"></script>\n'
      : '';
  });
  if (replacedScripts !== scriptMatches.length) {
    throw new Error('Script list changed while rewriting index.html (' + replacedScripts + ' / ' + scriptMatches.length + ')');
  }
  fs.writeFileSync(path.join(buildRoot, 'index.html'), outputHtml, 'utf8');

  const coreFiles = [
    ['index.html', path.join(buildRoot, 'index.html')],
    ['css/app.min.css', cssOut],
    ['locales/zh-CN.min.js', path.join(buildRoot, 'locales', 'zh-CN.min.js')],
    ['locales/i18n.min.js', path.join(buildRoot, 'locales', 'i18n.min.js')],
    ['app.min.js', path.join(buildRoot, 'app.min.js')]
  ];
  let rawBytes = 0;
  let gzipBytes = 0;
  console.log('=== Shellbreak ' + (isTapTap ? 'TapTap' : 'Web') + ' Release Build ===');
  console.log('Source root: ' + ROOT);
  console.log('Output root: ' + OUT_DIR);
  console.log('Bundled ' + scriptPaths.length + ' classic scripts in index.html order.');
  console.log('Core boot HTTP requests: 5 bundled/runtime files; locale and app scripts load before game startup.');
  for (const [label, file] of coreFiles) {
    const data = fs.readFileSync(file);
    const gzipped = gzipSync(data, { level: 9 });
    rawBytes += data.length;
    gzipBytes += gzipped.length;
    console.log('  ' + label.padEnd(24) + ' raw=' + fmtKB(data.length).padStart(9) + ' gzip=' + fmtKB(gzipped.length).padStart(9));
  }
  console.log('Core bundle total: raw=' + fmtKB(rawBytes) + ' gzip=' + fmtKB(gzipBytes));
  console.log('Runtime assets copied: files=' + assetStats.files + ' size=' + (assetStats.bytes / 1048576).toFixed(2) + ' MiB');
  console.log('Total release files: ' + countFiles(buildRoot));
}

async function main() {
  assertSource();
  if (isTapTap && (isInside(ROOT, OUT_DIR) || isInside(OUT_DIR, ROOT))) {
    throw new Error('TapTap bundle output and staged source tree must not overlap');
  }
  if (isTapTap && fs.existsSync(OUT_DIR)) {
    throw new Error('TapTap output directory already exists: ' + OUT_DIR);
  }
  const config = fs.readFileSync(path.join(ROOT, 'src', 'config.js'), 'utf8');
  const version = /\bVERSION\s*:\s*['"]([^'"]+)['"]/.exec(config)?.[1] || 'unknown';
  const parent = path.dirname(OUT_DIR);
  fs.mkdirSync(parent, { recursive: true });
  const workRoot = fs.mkdtempSync(path.join(parent, '.shellbreak-release-'));
  const buildRoot = path.join(workRoot, 'bundle');
  let backup = null;

  try {
    await build(buildRoot);
    if (!isTapTap && fs.existsSync(OUT_DIR)) {
      backup = path.join(workRoot, 'previous-web');
      fs.renameSync(OUT_DIR, backup);
    }
    try {
      fs.renameSync(buildRoot, OUT_DIR);
    } catch (error) {
      if (backup && fs.existsSync(backup) && !fs.existsSync(OUT_DIR)) fs.renameSync(backup, OUT_DIR);
      throw error;
    }
    console.log('Game version: ' + version);
  } finally {
    fs.rmSync(workRoot, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
