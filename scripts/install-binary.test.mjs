import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import test from 'node:test';

const script = resolve('deploy/install.sh');
function fixture() {
  const temp = mkdtempSync(join(tmpdir(), 'subnest-installer-'));
  const bin = join(temp, 'bin'), assets = join(temp, 'assets'), root = join(temp, 'root');
  mkdirSync(bin); mkdirSync(assets); mkdirSync(root);
  const executable = (name, body) => writeFileSync(join(bin, name), `#!/bin/bash\nset -eu\n${body}\n`, { mode: 0o755 });
  executable('uname', 'if [ "$1" = -s ]; then echo Linux; else echo x86_64; fi');
  executable('id', 'echo 0');
  executable('flock', 'exit 0');
  executable('getent', 'echo subnest');
  executable('useradd', 'exit 1');
  executable('systemctl', 'echo "$*" >> "$FIXTURE/log"; if [ "${FAIL_RESTART:-}" = 1 ] && [ "$1" = restart ]; then exit 1; fi');
  executable('install', `if [ "$1" = -d ]; then
    for arg in "$@"; do case "$arg" in /*) mkdir -p "$arg" ;; esac; done
  else cp "$3" "$4"; chmod "$2" "$4"; fi`);
  executable('curl', `url=""; out=""; while [ "$#" -gt 0 ]; do
    case "$1" in -o) out="$2"; shift 2 ;; https://*) url="$1"; shift ;; http://*) exit 0 ;; *) shift ;; esac
  done
  if [[ "$url" = */latest ]]; then printf 'https://github.com/zxyszx/subnest/releases/tag/v1.2.3'; else cp "$FIXTURE/assets/\${url##*/}" "$out"; fi`);
  // macOS lacks sha256sum; delegate to its standard shasum for isolated tests.
  if (spawnSync('sha256sum', ['--version']).error) executable('sha256sum', 'exec shasum -a 256 "$@"');
  writeFileSync(join(assets, 'renewlet'), '#!/bin/sh\necho fixture-binary\n', { mode: 0o755 });
  assert.equal(spawnSync('tar', ['-czf', join(assets, 'renewlet_1.2.3_linux_amd64.tar.gz'), '-C', assets, 'renewlet']).status, 0);
  const hash = createHash('sha256').update(readFileSync(join(assets, 'renewlet_1.2.3_linux_amd64.tar.gz'))).digest('hex');
  writeFileSync(join(assets, 'checksums.txt'), `${hash}  renewlet_1.2.3_linux_amd64.tar.gz\n`);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, SUBNEST_INSTALL_ROOT: root, FIXTURE: temp };
  return { temp, root, assets, env, run: (...args) => spawnSync('bash', [script, ...args], { encoding: 'utf8', env }) };
}
test('binary install verifies release, persists secrets, updates and uninstalls without deleting data', () => {
  const f = fixture();
  try {
    const first = f.run('install'); assert.equal(first.status, 0, first.stderr);
    const envPath = join(f.root, 'etc/subnest/subnest.env');
    const env = readFileSync(envPath, 'utf8');
    assert.match(env, /PB_ENCRYPTION_KEY=[a-f0-9]{32}\n/);
    assert.match(env, /SUBNEST_LISTEN=127.0.0.1:3000/);
    assert.match(readFileSync(join(f.root, 'etc/systemd/system/subnest.service'), 'utf8'), /User=subnest/);
    writeFileSync(join(f.root, 'var/lib/subnest/database-marker'), 'keep');
    const update = f.run('update', '1.2.3'); assert.equal(update.status, 0, update.stderr);
    assert.equal(readFileSync(envPath, 'utf8'), env);
    assert.ok(existsSync(join(f.root, 'opt/subnest/renewlet.previous')));
    const remove = f.run('uninstall'); assert.equal(remove.status, 0, remove.stderr);
    assert.equal(readFileSync(join(f.root, 'var/lib/subnest/database-marker'), 'utf8'), 'keep');
    assert.equal(readFileSync(envPath, 'utf8'), env);
    assert.equal(existsSync(join(f.root, 'etc/systemd/system/subnest.service')), false);
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
test('checksum failure never installs a binary or starts a service', () => {
  const f = fixture();
  try {
    writeFileSync(join(f.assets, 'checksums.txt'), `${'0'.repeat(64)}  renewlet_1.2.3_linux_amd64.tar.gz\n`);
    assert.notEqual(f.run('install', 'v1.2.3').status, 0);
    assert.equal(existsSync(join(f.root, 'opt/subnest/current/renewlet')), false);
    assert.equal(existsSync(join(f.temp, 'log')), false);
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
test('invalid listener fails before replacing an existing binary', () => {
  const f = fixture();
  try {
    assert.equal(f.run('install', '1.2.3').status, 0);
    const binary = join(f.root, 'opt/subnest/current/renewlet');
    writeFileSync(binary, '#!/bin/sh\necho original\n', { mode: 0o755 });
    const envPath = join(f.root, 'etc/subnest/subnest.env');
    writeFileSync(envPath, readFileSync(envPath, 'utf8').replace('127.0.0.1:3000', 'invalid:3000'));
    assert.notEqual(f.run('update', '1.2.3').status, 0);
    assert.match(readFileSync(binary, 'utf8'), /original/);
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
test('Docker --start prepares secrets and starts Compose while preserving existing configuration', () => {
  const temp = mkdtempSync(join(tmpdir(), 'subnest-compose-installer-'));
  try {
    const bin = join(temp, 'bin'); mkdirSync(bin);
    writeFileSync(join(bin, 'docker'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$DOCKER_LOG"\n', { mode: 0o755 });
    writeFileSync(join(temp, 'docker-compose.yml'), readFileSync('deploy/docker-compose.yml'));
    writeFileSync(join(temp, '.env'), readFileSync('deploy/env.example'));
    const run = () => spawnSync('bash', [resolve('deploy/docker-deploy.sh'), '--start'], { cwd: temp, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, DOCKER_LOG: join(temp, 'docker.log') } });
    const first = run(); assert.equal(first.status, 0, first.stderr);
    const env = readFileSync(join(temp, '.env'), 'utf8');
    assert.match(env, /PB_ENCRYPTION_KEY="[a-f0-9]{32}"/);
    const log = readFileSync(join(temp, 'docker.log'), 'utf8');
    assert.match(log, /--env-file \.env config --quiet/);
    assert.match(log, /--env-file \.env pull/);
    assert.match(log, /--env-file \.env up -d/);
    assert.equal(run().status, 0);
    assert.equal(readFileSync(join(temp, '.env'), 'utf8'), env);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});
test('failed service restart restores the previous binary and preserves configuration', () => {
  const f = fixture();
  try {
    assert.equal(f.run('install', '1.2.3').status, 0);
    const binary = join(f.root, 'opt/subnest/current/renewlet');
    const envPath = join(f.root, 'etc/subnest/subnest.env');
    const env = readFileSync(envPath, 'utf8');
    writeFileSync(binary, '#!/bin/sh\necho previous-binary\n', { mode: 0o755 });
    f.env.FAIL_RESTART = '1';
    const result = f.run('update', '1.2.3');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Database migrations are not automatically rolled back/);
    assert.match(readFileSync(binary, 'utf8'), /previous-binary/);
    assert.equal(readFileSync(envPath, 'utf8'), env);
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
test('binary reinstall refuses a lost encryption key when a database already exists', () => {
  const f = fixture();
  try {
    assert.equal(f.run('install', '1.2.3').status, 0);
    const envPath = join(f.root, 'etc/subnest/subnest.env');
    writeFileSync(join(f.root, 'var/lib/subnest/data.db'), 'existing-database');
    rmSync(envPath);
    const result = f.run('install', '1.2.3');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /original PB_ENCRYPTION_KEY/);
    assert.equal(existsSync(envPath), false);
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
test('binary update rejects invalid keys and out-of-range ports before replacing the program', () => {
  const f = fixture();
  try {
    assert.equal(f.run('install', '1.2.3').status, 0);
    const binary = join(f.root, 'opt/subnest/current/renewlet');
    const envPath = join(f.root, 'etc/subnest/subnest.env');
    const config = readFileSync(envPath, 'utf8');
    writeFileSync(binary, '#!/bin/sh\necho original\n', { mode: 0o755 });
    for (const invalid of [config.replace(/^PB_ENCRYPTION_KEY=.*$/m, 'PB_ENCRYPTION_KEY=short'), config.replace('127.0.0.1:3000', '127.0.0.1:65536')]) {
      writeFileSync(envPath, invalid);
      assert.notEqual(f.run('update', '1.2.3').status, 0);
      assert.match(readFileSync(binary, 'utf8'), /original/);
    }
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
function dockerFixture() {
  const temp = mkdtempSync(join(tmpdir(), 'subnest-compose-review-'));
  const bin = join(temp, 'bin'); mkdirSync(bin);
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\nprintf "%s | data=%s\\n" "$*" "${RENEWLET_DATA_DIR:-}" >> "$DOCKER_LOG"\n', { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, DOCKER_LOG: join(temp, 'docker.log') };
  return { temp, bin, env, run: (...args) => spawnSync('bash', [resolve('deploy/docker-deploy.sh'), ...args], { cwd: temp, encoding: 'utf8', env }) };
}
test('Docker start uses custom Compose, env and data paths consistently', () => {
  const f = dockerFixture();
  try {
    writeFileSync(join(f.temp, 'stack.yml'), readFileSync('deploy/docker-compose.yml'));
    writeFileSync(join(f.temp, 'production.env'), readFileSync('deploy/env.example'));
    Object.assign(f.env, { RENEWLET_COMPOSE_FILE: 'stack.yml', RENEWLET_ENV_FILE: 'production.env', RENEWLET_DATA_DIR: './custom-data' });
    const result = f.run('--start'); assert.equal(result.status, 0, result.stderr);
    const log = readFileSync(join(f.temp, 'docker.log'), 'utf8');
    assert.ok(log.includes('-f stack.yml --env-file production.env pull | data=./custom-data'));
    assert.match(log, /compose --project-directory /);
    assert.ok(existsSync(join(f.temp, 'custom-data')));
    assert.equal(existsSync(join(f.temp, '.env')), false);
    delete f.env.RENEWLET_DATA_DIR;
    assert.equal(f.run('--start').status, 0);
    assert.ok(readFileSync(join(f.temp, 'docker.log'), 'utf8').trim().endsWith('up -d | data=./custom-data'));
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
test('Docker refuses missing encryption config for existing data and validates options before mutation', () => {
  const f = dockerFixture();
  try {
    assert.notEqual(f.run('--unknown').status, 0);
    assert.equal(existsSync(join(f.temp, 'docker.log')), false);
    writeFileSync(join(f.temp, 'docker-compose.yml'), readFileSync('deploy/docker-compose.yml'));
    mkdirSync(join(f.temp, 'data')); writeFileSync(join(f.temp, 'data/data.db'), 'existing');
    assert.match(f.run().stderr, /original .env and PB_ENCRYPTION_KEY/);
    assert.equal(existsSync(join(f.temp, '.env')), false);
    writeFileSync(join(f.temp, '.env'), readFileSync('deploy/env.example'));
    const result = f.run(); assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Restore the original key/);
    assert.match(readFileSync(join(f.temp, '.env'), 'utf8'), /PB_ENCRYPTION_KEY=""/);
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
test('failed Docker config download never leaves a partial file for the next run', () => {
  const f = dockerFixture();
  try {
    writeFileSync(join(f.bin, 'curl'), '#!/bin/sh\nwhile [ "$#" -gt 0 ]; do if [ "$1" = -o ]; then echo partial > "$2"; exit 22; fi; shift; done\nexit 22\n', { mode: 0o755 });
    const result = f.run(); assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Download failed/);
    assert.equal(existsSync(join(f.temp, 'docker-compose.yml')), false);
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
test('Docker release ZIP keeps its pinned image without downloading the main env template', () => {
  const f = dockerFixture();
  try {
    writeFileSync(join(f.temp, 'docker-compose.yml'), readFileSync('deploy/docker-compose.yml'));
    writeFileSync(join(f.temp, 'env.example'), readFileSync('deploy/env.example', 'utf8').replace('ghcr.io/zxyszx/subnest:latest', 'ghcr.io/zxyszx/subnest:0.3.133-rc.1'));
    writeFileSync(join(f.bin, 'curl'), '#!/bin/sh\necho "Unexpected network download" >&2\nexit 1\n', { mode: 0o755 });
    const first = f.run('--start'); assert.equal(first.status, 0, first.stderr);
    const config = readFileSync(join(f.temp, '.env'), 'utf8');
    assert.match(config, /ghcr\.io\/zxyszx\/subnest:0\.3\.133-rc\.1/);
    assert.match(config, /^PB_ENCRYPTION_KEY="[a-f0-9]{32}"$/m);
    const second = f.run('--start'); assert.equal(second.status, 0, second.stderr);
    assert.equal(readFileSync(join(f.temp, '.env'), 'utf8'), config);
  } finally { rmSync(f.temp, { recursive: true, force: true }); }
});
