#!/usr/bin/env bash
# 一键 Docker 部署引导脚本。
# 触发时机：用户在空目录手动执行；依赖 Docker Compose v2，以及 curl/wget 与 openssl 或 /dev/urandom。
# 可覆盖变量：RENEWLET_RAW_BASE、RENEWLET_COMPOSE_FILE、RENEWLET_ENV_FILE、RENEWLET_DATA_DIR。
set -euo pipefail
umask 077

RAW_BASE="${RENEWLET_RAW_BASE:-https://raw.githubusercontent.com/zxyszx/subnest/main/deploy}"
COMPOSE_FILE="${RENEWLET_COMPOSE_FILE:-docker-compose.yml}"
ENV_FILE="${RENEWLET_ENV_FILE:-.env}"
DATA_DIR="${RENEWLET_DATA_DIR:-data}"

log() {
  printf '%s\n' "$*"
}

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

download() {
  local url="$1"
  local target="$2"
  local staged
  mkdir -p "$(dirname "$target")"
  staged=$(mktemp "${target}.download.XXXXXX")

  if command -v curl >/dev/null 2>&1; then
    if ! curl -fsSL "$url" -o "$staged"; then rm -f "$staged"; fail "Download failed: $url"; fi
  elif command -v wget >/dev/null 2>&1; then
    if ! wget -qO "$staged" "$url"; then rm -f "$staged"; fail "Download failed: $url"; fi
  else
    rm -f "$staged"
    fail "curl or wget is required to download deployment files"
  fi
  [ -s "$staged" ] || { rm -f "$staged"; fail "Empty download: $url"; }
  mv "$staged" "$target"
}

require_docker_compose() {
  if ! command -v docker >/dev/null 2>&1; then
    fail "Docker is not installed. Install Docker first, then rerun this script"
  fi

  if ! docker compose version >/dev/null 2>&1; then
    fail "Docker Compose v2 is not available. Install the Docker Compose plugin, then rerun this script"
  fi
}

random_pb_encryption_key() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 16
    return
  fi

  if [ -r /dev/urandom ]; then
    if command -v od >/dev/null 2>&1; then
      od -An -N16 -tx1 /dev/urandom | tr -d ' \n'
      printf '\n'
      return
    fi
  fi

  fail "openssl or /dev/urandom is required to generate PB_ENCRYPTION_KEY"
}

random_cron_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 32
    return
  fi

  if [ -r /dev/urandom ]; then
    if command -v od >/dev/null 2>&1; then
      od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
      printf '\n'
      return
    fi
  fi

  fail "openssl or /dev/urandom is required to generate CRON_SECRET"
}

env_value_length() {
  # LC_ALL=C 按字节计数；PB_ENCRYPTION_KEY 是 32 字符 ASCII secret，不能受本地 locale 影响。
  printf '%s' "$1" | LC_ALL=C wc -c | tr -d '[:space:]'
}

ensure_env_value() {
  local key="$1"
  local value="$2"
  local current_value=""
  local escaped_value

  # sed replacement 中 / 和 & 有特殊含义，写入 secret 前必须转义，避免生成的 .env 被截断或重复匹配文本。
  escaped_value=$(printf '%s' "$value" | sed 's/[\/&]/\\&/g')

  if grep -Eq "^${key}=" "$ENV_FILE"; then
    current_value=$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 | cut -d= -f2-)
    current_value=$(printf '%s' "$current_value" | sed -E "s/^['\"]//; s/['\"]$//")

    if [ -z "$current_value" ]; then
      sed -i.bak "s/^${key}=.*/${key}=\"${escaped_value}\"/" "$ENV_FILE"
      rm -f "${ENV_FILE}.bak"
      log "Generated ${key}"
    else
      # 已有非空 secret 永不覆盖，避免重新部署时无意轮换 PB 加密 key 或 Cron token。
      log "Keeping existing ${key}"
    fi
  else
    printf '%s="%s"\n' "$key" "$value" >>"$ENV_FILE"
    log "Added ${key}"
  fi
}

validate_pb_encryption_key() {
  local current_value=""
  local current_length

  if ! grep -Eq "^PB_ENCRYPTION_KEY=" "$ENV_FILE"; then
    return
  fi

  current_value=$(grep -E "^PB_ENCRYPTION_KEY=" "$ENV_FILE" | tail -n 1 | cut -d= -f2-)
  current_value=$(printf '%s' "$current_value" | sed -E "s/^['\"]//; s/['\"]$//")

  if [ -z "$current_value" ]; then
    return
  fi

  current_length=$(env_value_length "$current_value")
  if [ "$current_length" != "32" ]; then
    fail "PB_ENCRYPTION_KEY must be exactly 32 characters; got ${current_length}. Generate one with: openssl rand -hex 16. If this deployment already has encrypted data, restore the original valid 32-character key instead of rotating it."
  fi
}

ensure_pb_encryption_key() {
  validate_pb_encryption_key
  ensure_env_value "PB_ENCRYPTION_KEY" "$(random_pb_encryption_key)"
  validate_pb_encryption_key
}

detect_access_url() {
  local port="3000"

  if grep -Eq '^PORT=' "$ENV_FILE"; then
    port=$(grep -E '^PORT=' "$ENV_FILE" | tail -n 1 | sed -E 's/^PORT="?([^"]*)"?$/\1/')
  fi

  printf 'http://localhost:%s/setup' "$port"
}

main() {
  [ "$#" -le 1 ] || fail "Usage: docker-deploy.sh [--start]"
  case "${1:-}" in ""|--start) ;; *) fail "Unknown option: $1 (supported: --start)" ;; esac
  require_docker_compose

  log "Preparing Renewlet Docker deployment in $(pwd)"
  if [ -f "$ENV_FILE" ]; then
    local configured_data
    configured_data=$(sed -n 's/^RENEWLET_DATA_DIR=//p' "$ENV_FILE" | tail -1 | sed -E "s/^['\"]//; s/['\"]$//")
    if [ -n "$configured_data" ]; then
      if [ -n "${RENEWLET_DATA_DIR:-}" ] && [ "$DATA_DIR" != "$configured_data" ]; then
        fail "RENEWLET_DATA_DIR differs from the saved configuration. Migrate data and edit $ENV_FILE explicitly before changing the data directory."
      fi
      DATA_DIR="$configured_data"
    fi
  fi

  if [ ! -f "$COMPOSE_FILE" ]; then
    download "${RAW_BASE}/docker-compose.yml" "$COMPOSE_FILE"
    log "Downloaded ${COMPOSE_FILE}"
  else
    log "Keeping existing ${COMPOSE_FILE}"
  fi

  if [ ! -f "$ENV_FILE" ]; then
    [ ! -f "$DATA_DIR/data.db" ] || fail "Existing database found without configuration. Restore the original .env and PB_ENCRYPTION_KEY before reinstalling."
    local bundled_env
    bundled_env="$(dirname "$COMPOSE_FILE")/env.example"
    if [ -f "$bundled_env" ]; then
      mkdir -p "$(dirname "$ENV_FILE")"
      cp "$bundled_env" "$ENV_FILE"
      log "Copied bundled ${bundled_env} to ${ENV_FILE}"
    else
      download "${RAW_BASE}/env.example" "$ENV_FILE"
      log "Downloaded ${ENV_FILE}"
    fi
  else
    log "Keeping existing ${ENV_FILE}"
  fi

  if [ -f "$DATA_DIR/data.db" ]; then
    local existing_key
    existing_key=$(sed -n 's/^PB_ENCRYPTION_KEY=//p' "$ENV_FILE" | tail -1 | sed -E "s/^['\"]//; s/['\"]$//")
    [ -n "$existing_key" ] || fail "Existing database found without PB_ENCRYPTION_KEY. Restore the original key; a replacement cannot decrypt existing settings."
  fi

  mkdir -p "$DATA_DIR"
  # 权限调整尽力而为：部分 NAS/Windows 文件系统不支持 chmod，部署不应因此失败。
  chmod 700 "$DATA_DIR" 2>/dev/null || true
  chmod 600 "$ENV_FILE" 2>/dev/null || true

  ensure_pb_encryption_key
  ensure_env_value "CRON_SECRET" "$(random_cron_secret)"
  ensure_env_value "RENEWLET_DATA_DIR" "$DATA_DIR"

  log ""
  log "Renewlet deployment files are ready."
  local compose_args=(--project-directory "$PWD" -f "$COMPOSE_FILE" --env-file "$ENV_FILE")

  case "${1:-}" in
    --start)
      export RENEWLET_DATA_DIR="$DATA_DIR"
      docker compose "${compose_args[@]}" config --quiet
      docker compose "${compose_args[@]}" pull
      docker compose "${compose_args[@]}" up -d
      ;;
    "") ;;
    *) fail "Unknown option: $1 (supported: --start)" ;;
  esac
  log ""
  log "Start:"
  printf '  docker compose'; printf ' %q' "${compose_args[@]}"; printf ' up -d\n'
  log ""
  log "Open:"
  log "  $(detect_access_url)"
  log ""
  log "Common commands:"
  local operation
  for operation in 'logs -f' pull 'up -d' down; do
    printf '  docker compose'; printf ' %q' "${compose_args[@]}"; printf ' %s\n' "$operation"
  done
}

main "$@"
