import fs from 'node:fs';

const locked = JSON.parse(fs.readFileSync('upstream.lock.json', 'utf8'));
const latestRequested = process.argv.includes('--latest');
const endpoint = 'https://api.github.com/repos/TwiceDrop/genshin_artifact/';
const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'mona-static-github-actions',
  ...(process.env.GITHUB_TOKEN ? {Authorization: 'Bearer ' + process.env.GITHUB_TOKEN} : {})
};

async function json(path) {
  const response = await fetch(endpoint + path, {headers, signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error('GitHub API ' + response.status + ': ' + path);
  return response.json();
}

// Upstream used three-part tags (v7.2.03) and switched to four parts (v8.0.1.0).
// Accept three or more numeric parts and treat missing trailing parts as 0.
function compare(a, b) {
  const parse = value => {
    if (!/^v\d+(\.\d+){2,}$/.test(value)) throw new Error('Unexpected release tag: ' + value);
    return value.substring(1).split('.').map(Number);
  };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

// Upstream v8 moved every calculation to a native host (Tauri desktop or the
// Android plugin), so a v8 build loads in a browser but cannot calculate.
// Follow only stable releases up to the supported major version.
const supportedMajor = locked.supportedMajor;
if (!Number.isInteger(supportedMajor)) throw new Error('upstream.lock.json needs an integer supportedMajor');
const major = value => Number(value.substring(1).split('.')[0]);
if (major(locked.tag) > supportedMajor) throw new Error('Pinned tag is newer than supportedMajor: ' + locked.tag);

let tag = locked.tag, commit = locked.commit;
if (latestRequested) {
  const releases = await json('releases?per_page=100');
  const candidates = releases.filter(release => !release.draft && !release.prerelease
    && /^v\d+(\.\d+){2,}$/.test(release.tag_name) && major(release.tag_name) <= supportedMajor);
  if (!candidates.length) throw new Error('No stable release found for major version ' + supportedMajor);
  const release = candidates.reduce((best, next) => compare(next.tag_name, best.tag_name) > 0 ? next : best);
  if (compare(release.tag_name, tag) >= 0) {
    tag = release.tag_name;
    const ref = await json('git/ref/tags/' + encodeURIComponent(tag));
    let obj = ref.object;
    if (obj?.type === 'tag') obj = (await json('git/tags/' + obj.sha)).object;
    if (obj?.type !== 'commit' || !/^[a-f0-9]{40}$/.test(obj.sha)) throw new Error('Release tag must resolve to a commit');
    commit = obj.sha;
  }
}

if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid upstream commit');
const lines = ['tag=' + tag, 'commit=' + commit, 'release_changed=' + String(tag !== locked.tag)].join('\n') + '\n';
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines);
console.log('Resolved upstream release ' + tag + ' at ' + commit + (latestRequested ? ' (latest stable)' : ' (pinned)'));
