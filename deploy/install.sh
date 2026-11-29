#!/usr/bin/env bash
# SubNest Linux binary installer. Does not install or require Docker.
set -euo pipefail
umask 077

fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }
ACTION="${1:-install}"
VERSION="${2:-latest}"
REPO="zxyszx/subnest"
# Prefix permits staging/testing without writing to the host system directories.
PREFIX="${SUBNEST_INSTALL_ROOT:-}"
CONFIG="$PREFIX/etc/subnest"
DATA="$PREFIX/var/lib/subnest"
BIN="$PREFIX/opt/subnest"
UNIT="$PREFIX/etc/systemd/system/subnest.service"
ENV_FILE="$CONFIG/subnest.env"
SERVICE_USER="subnest"

case "$ACTION" in install|update|uninstall|status) ;; *) fail 'Usage: install.sh [install|update|uninstall|status] [version|latest]' ;; esac
[ "$(uname -s)" = Linux ] || fail 'This installer requires Linux with systemd (Debian/Ubuntu).'
[ "$(id -u)" = 0 ] || fail 'Run with sudo bash or as root.'
command -v systemctl >/dev/null || fail 'systemd is required.'
if [ "$ACTION" = status ]; then exec systemctl status subnest --no-pager; fi
command -v flock >/dev/null || fail 'Install util-linux (flock) first.'
mkdir -p "$CONFIG"
exec 9>"$CONFIG/install.lock"
flock -n 9 || fail 'Another installer is running.'
if [ "$ACTION" = uninstall ]; then
  systemctl disable --now subnest
  rm -f "$UNIT"
  systemctl daemon-reload
  printf 'Service removed. Binary, configuration and data retained at %s, %s and %s.\n' "$BIN" "$CONFIG" "$DATA"
  exit 0
fi
if [ "$ACTION" = update ]; then
  [ -x "$BIN/current/renewlet" ] && [ -f "$ENV_FILE" ] && [ -f "$UNIT" ] || fail 'No complete installation found; run install first.'
fi
for cmd in curl tar sha256sum openssl install getent useradd sed tr awk; do command -v "$cmd" >/dev/null || fail "Required command not found: $cmd"; done
case "$(uname -m)" in x86_64|amd64) ARCH=amd64 ;; aarch64|arm64) ARCH=arm64 ;; *) fail 'Only amd64 and arm64 are supported.' ;; esac
if [ "$VERSION" = latest ]; then
  RELEASE_URL=$(curl --proto '=https' --tlsv1.2 -fsSL -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest")
  VERSION="${RELEASE_URL##*/}"
fi
VERSION="${VERSION#v}"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9.-]+)?$ ]] || fail 'Invalid release version.'
ASSET="renewlet_${VERSION}_linux_${ARCH}.tar.gz"
TEMP=$(mktemp -d)
trap 'rm -rf "$TEMP"' EXIT
BASE="https://github.com/$REPO/releases/download/v$VERSION"
curl --proto '=https' --tlsv1.2 -fsSL --retry 3 "$BASE/$ASSET" -o "$TEMP/$ASSET"
curl --proto '=https' --tlsv1.2 -fsSL --retry 3 "$BASE/checksums.txt" -o "$TEMP/checksums.txt"
EXPECTED=$(awk -v file="$ASSET" '$2 == file || $2 == "*"file { print $1 }' "$TEMP/checksums.txt")
[[ "$EXPECTED" =~ ^[0-9a-fA-F]{64}$ ]] || fail 'Release checksum missing or ambiguous.'
printf '%s  %s\n' "$EXPECTED" "$TEMP/$ASSET" | sha256sum -c -
# Extract only the named binary to stdout; never unpack arbitrary archive paths.
tar -xOzf "$TEMP/$ASSET" renewlet > "$TEMP/renewlet"
[ -s "$TEMP/renewlet" ] || fail 'Empty release binary.'
chmod 755 "$TEMP/renewlet"
"$TEMP/renewlet" --version

if ! getent passwd "$SERVICE_USER" >/dev/null; then
  useradd --system --user-group --home-dir "$DATA" --no-create-home --shell /usr/sbin/nologin "$SERVICE_USER"
fi
install -d -m 755 "$BIN" "$BIN/current"
install -d -m 700 -o "$SERVICE_USER" -g "$SERVICE_USER" "$DATA"
if [ ! -f "$ENV_FILE" ]; then
  [ ! -f "$DATA/data.db" ] || fail 'Existing database found without configuration. Restore subnest.env with the original PB_ENCRYPTION_KEY before reinstalling.'
  KEY=$(openssl rand -hex 16)
  SECRET=$(openssl rand -hex 32)
  cat > "$ENV_FILE" <<CONFIG_EOF
PB_ENCRYPTION_KEY=$KEY
CRON_SECRET=$SECRET
APP_URL=http://localhost:3000
SUBNEST_LISTEN=127.0.0.1:3000
GOMEMLIMIT=128MiB
TZ=Asia/Shanghai
RENEWLET_SELF_UPDATE_ENABLED=false
CONFIG_EOF
  chmod 600 "$ENV_FILE"
fi
chmod 600 "$ENV_FILE"
EXISTING_KEY=$(sed -n 's/^PB_ENCRYPTION_KEY=//p' "$ENV_FILE" | tail -1 | tr -d '\"\047')
[ "${#EXISTING_KEY}" -eq 32 ] || fail 'PB_ENCRYPTION_KEY must contain exactly 32 characters. Restore the original key for existing data.'
LISTEN=$(sed -n 's/^SUBNEST_LISTEN=//p' "$ENV_FILE" | tail -1 | tr -d '\"\047')
[[ "$LISTEN" =~ ^(127\.0\.0\.1|0\.0\.0\.0):([0-9]+)$ ]] || fail 'SUBNEST_LISTEN must be an IPv4 address with port (127.0.0.1 or 0.0.0.0).'
HEALTH_PORT="${BASH_REMATCH[2]}"
if [[ ${#HEALTH_PORT} -gt 5 ]] || (( 10#$HEALTH_PORT < 1 || 10#$HEALTH_PORT > 65535 )); then
  fail 'SUBNEST_LISTEN port must be between 1 and 65535.'
fi
# Keep existing secrets, URL and listen address on reinstalls and updates.
if [ -f "$BIN/current/renewlet" ]; then cp -p "$BIN/current/renewlet" "$BIN/renewlet.previous"; fi
if [ -f "$UNIT" ]; then cp -p "$UNIT" "$TEMP/previous.service"; fi
install -m 755 "$TEMP/renewlet" "$BIN/current/renewlet.next"
mv -f "$BIN/current/renewlet.next" "$BIN/current/renewlet"
mkdir -p "$(dirname "$UNIT")"
cat > "$UNIT" <<UNIT_EOF
[Unit]
Description=SubNest subscription and sharing manager
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$DATA
EnvironmentFile=$ENV_FILE
ExecStart=$BIN/current/renewlet serve --http=\${SUBNEST_LISTEN} --dir=$DATA --encryptionEnv=PB_ENCRYPTION_KEY
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
UNIT_EOF
chmod 644 "$UNIT"
systemctl daemon-reload
READY=false
if systemctl enable subnest && systemctl restart subnest; then
  # Health is checked against the configured listener without sourcing a root-owned env as shell code.
  for ((attempt=0; attempt<20; attempt++)); do
    if curl -fsS --max-time 2 "http://127.0.0.1:$HEALTH_PORT/api/app/health" >/dev/null && systemctl is-active --quiet subnest; then READY=true; break; fi
    sleep 1
  done
fi
if [ "$READY" != true ]; then
  systemctl stop subnest || true
  if [ -f "$BIN/renewlet.previous" ]; then
    cp -p "$BIN/renewlet.previous" "$BIN/current/renewlet"
    if [ -f "$TEMP/previous.service" ]; then cp -p "$TEMP/previous.service" "$UNIT"; fi
    systemctl daemon-reload
    systemctl restart subnest || true
  fi
  fail 'Service health check failed. Previous binary restored if available. Inspect: journalctl -u subnest -n 100. Database migrations are not automatically rolled back; restore a full backup if necessary.'
fi
printf 'SubNest %s installed. Listener: %s\nConfig: %s\nData: %s\n' "$VERSION" "$LISTEN" "$ENV_FILE" "$DATA"
printf 'Set APP_URL to your HTTPS domain and configure 1Panel reverse proxy. Restart after edits: sudo systemctl restart subnest\n'
