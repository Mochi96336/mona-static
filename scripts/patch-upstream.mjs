import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'upstream');
const base = process.argv[3] || '/mona-static/';
if (!/^\/[A-Za-z0-9_.-]+\/$/.test(base)) {
  throw new Error('Expected a GitHub Pages project base such as /mona-static/');
}

function update(relativePath, oldText, newText) {
  const filename = path.join(root, relativePath);
  const before = fs.readFileSync(filename, 'utf8');
  if (!before.includes(oldText)) {
    throw new Error('Upstream changed; patch no longer applies: ' + relativePath + ' :: ' + oldText);
  }
  fs.writeFileSync(filename, before.replace(oldText, newText));
  console.log('Patched ' + relativePath);
}

const config = [
  'MONA_NEED_BEIAN: false',
  'MONA_ROUTE_MODE: hash',
  'MONA_TITLE: Mona Static',
  'MONA_NEED_MIGRATE: false',
  'TAURI: false',
  'USE_CDN: false',
  'MONA_STATIC: true',
  ''
].join('\n');
fs.writeFileSync(path.join(root, '.env.static.yaml'), config);

update('src/platform/native.mjs',
  "if (['127.0.0.1','localhost'].includes(location.hostname)) {",
  "if (!process.env.MONA_STATIC && ['127.0.0.1','localhost'].includes(location.hostname)) {");

// v8 removed the MONA_MOBILE branch from src/api/misc.js, and nothing in the
// upstream source calls getComputeResultAnalysis, so there is no patch to apply.

// Skip the desktop updater, patch checks and online DSL refresh at startup.
update('src/App.vue',
  "\nonMounted(() => {\n",
  "\nonMounted(() => {\n    if (process.env.MONA_STATIC) return;\n");

update('src/components/import/MiyousheImport.vue',
  "<script setup>\n",
  "<script setup>\nconst staticSite = process.env.MONA_STATIC === true\n");
update('src/components/import/MiyousheImport.vue',
  '<section v-if="panel === panels.cookie" class="mys-login">',
  '<section v-if="!staticSite && panel === panels.cookie" class="mys-login">');
update('src/components/import/MiyousheImport.vue',
  "onMounted(async () => {\n",
  "onMounted(async () => {\n    if (staticSite) return\n");

update('src/router/router.js',
  'if (to.path === "/import") {',
  'if (to.path === "/import") {\n        if (process.env.MONA_STATIC) { next({ name: "artifact" }); return }');

// v7.2.06+ sends the first navigation to a login page unless offline mode was
// chosen or the local account service reports a signed-in user. A static site
// has no local service, so it is always offline and never follows cloud sync.
update('src/platform/login-gate.mjs',
  "export function isOfflineChosen() {\n",
  "export function isOfflineChosen() {\n    if (process.env.MONA_STATIC) return true\n");
update('src/platform/login-gate.mjs',
  "export function followCloudSession(sync, { api = cloudApi, events = globalThis.window } = {}) {\n",
  "export function followCloudSession(sync, { api = cloudApi, events = globalThis.window } = {}) {\n    if (process.env.MONA_STATIC) return Promise.resolve()\n");

// v7.2.06+ also sends web visitors of the calculator and team optimization
// pages to a notice asking them to install the desktop program. Both pages
// still run on WASM in the browser, so the static site skips that notice.
update('src/platform/web-version.mjs',
  "return !development && !native && !tauri",
  "return !process.env.MONA_STATIC && !development && !native && !tauri");

// Absolute URLs in the upstream generated catalog do not respect Vue publicPath.
// Rewrite those asset paths for GitHub Pages' project subdirectory.
let replaced = 0;
function visit(directory) {
  for (const dirent of fs.readdirSync(directory, {withFileTypes: true})) {
    const filename = path.join(directory, dirent.name);
    if (dirent.isDirectory()) {
      visit(filename);
    } else if (/\.(js|mjs|ts|vue|json|scss|css)$/.test(dirent.name)) {
      const before = fs.readFileSync(filename, 'utf8');
      const after = before.replaceAll('/release-assets/', base + 'release-assets/');
      if (after !== before) {
        fs.writeFileSync(filename, after);
        replaced++;
      }
    }
  }
}
visit(path.join(root, 'src'));
visit(path.join(root, 'beta-data'));

// The new /characters/ and /beta/ image references are local too.
// Restrict these replacements to the generated character catalog to avoid
// rewriting unrelated external image URLs and import paths.
const characterCatalogPath = path.join(root, 'src/assets/_gen_character.js');
let characterCatalog = fs.readFileSync(characterCatalogPath, 'utf8');
for (const directory of ['characters', 'beta']) {
  const before = '"/' + directory + '/';
  const after = '"' + base + directory + '/';
  if (!characterCatalog.includes(before)) {
    throw new Error('Upstream character image catalog changed: missing ' + before);
  }
  characterCatalog = characterCatalog.replaceAll(before, after);
}
fs.writeFileSync(characterCatalogPath, characterCatalog);
console.log('Rebased release-assets in ' + replaced + ' source files and new-character image paths to ' + base);
