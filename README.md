# SubNest

> This branch prepares **v0.3.133-rc.4**, a pre-release. Use the pinned candidate assets and commands in the [release notes](docs/release-notes/v0.3.133-en.md). Stable promotion is still pending.

<p align="center">
  <img src="./apps/web/public/logo.svg" alt="SubNest" width="320">
</p>

<p align="center">
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-0f172a?style=flat-square">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-ready-2496ed?style=flat-square">
  <img alt="Memory 20-30MiB" src="https://img.shields.io/badge/memory-20--30MiB-10b981?style=flat-square">
  <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-111827?style=flat-square">
</p>

SubNest 是一个自托管的订阅与合租管理工具。它统一管理订阅成本、账号续费、合租车位、车友到期、应收款与利润。

推荐Docker Compose部署，也支持更轻量的Linux二进制 + systemd一键安装，两种方式均可使用1Panel反向代理。

## 在线演示

<https://demo.renewlet.cc/>

使用 `demo@renewlet.local` / `renewlet-demo` 登录。数据会定期重置，请勿填写真实信息或凭据。

<p align="center">
  <img src="./docs/screenshots/renewlet-dashboard-zh.png" alt="Renewlet 中文仪表盘，展示月度支出、近期续费和支出分布" width="100%">
</p>

## 功能

- 记录订阅：价格、扣费周期、续费日、付款方式和备注都放在一处。
- 查看支出：按月或按年汇总费用，跟踪预算并换算不同币种。
- 续费提醒：按你的时区提前发送，渠道包括 Telegram、Notifyx、Webhook、企业微信、钉钉、邮件、Bark、Server酱、Discord 和 PushPlus。
- 录入和迁移：从截图、备忘录或表格生成可编辑草稿，确认后再导入；也可以导入导出 Renewlet 数据或迁入 Wallos 文件。
- 合租管理：每条订阅可以启用家庭共享，管理账号、车位、车友续费、应收与多币种利润。
- 日历和分享：把订阅续费和车友到期放进同一日历，或生成可隐藏金额的公开状态页。
- 账号安全：使用身份验证器、恢复码或通行密钥，也可以为密码登录开启 Cloudflare Turnstile。
- 自动化：通过只读 [Public API](docs/public-api.md) 接入 CLI、Shortcuts 和其他工具。

## 安装方式

| 方式 | 适合场景 | 需要安装 |
| --- | --- | --- |
| **Docker Compose（推荐）** | 普通用户、1Panel容器编排、方便维护与迁移 | Docker Engine、Docker Compose v2 |
| **二进制 + systemd（轻量）** | Debian/Ubuntu小服务器 | curl、tar、sha256sum、systemd，无需Docker |

两种方式都使用同一套Go/PocketBase/SQLite后端，前端嵌入程序，无需额外安装Node.js、MySQL或Redis。支持Linux amd64/arm64。Cloudflare Worker部署已移除；Turnstile验证码功能继续保留。

### 当前候选版：v0.3.133-rc.4

此版本是第一批修复预览，不是稳定版。测试前备份已有数据；不要用 `latest` 来安装候选版。完整变更和已知限制见[候选版说明](docs/release-notes/v0.3.133-zh.md)。

### Docker Compose安装（推荐）

先确认 `docker --version`、`docker compose version` 可用，并准备 `curl`、`unzip`、`openssl` 和 CA 证书。精简 Debian/Ubuntu 可先执行：

```bash
sudo apt-get update
sudo apt-get install -y curl unzip openssl ca-certificates
```

以下命令用于**新建空目录**，不要覆盖已有 `.env`：

```bash
mkdir -p subnest && cd subnest
curl -fL https://github.com/zxyszx/subnest/releases/download/v0.3.133-rc.4/renewlet-docker-v0.3.133-rc.4.zip -o subnest-docker.zip
unzip subnest-docker.zip
cd renewlet-docker-v0.3.133-rc.4
bash docker-deploy.sh --start
```

脚本生成加密密钥与调度密钥、校验Compose并启动容器。配置在 `.env`，数据在当前目录 `data/`；重新运行脚本保留原配置及密钥。打开 `http://服务器IP:3000/setup` 创建第一个管理员。

需要手动维护时，复制发行包中的 `env.example` 为 `.env`，填写两个密钥后启动：

```bash
cp -n env.example .env
sed -i.bak "s/^PB_ENCRYPTION_KEY=.*/PB_ENCRYPTION_KEY=\"$(openssl rand -hex 16)\"/" .env
sed -i.bak "s/^CRON_SECRET=.*/CRON_SECRET=\"$(openssl rand -hex 32)\"/" .env
rm -f .env.bak
chmod 600 .env
mkdir -p data
docker compose config --quiet
docker compose pull
docker compose up -d
```

手动密钥生成步骤仅用于首次空库安装。已有数据必须保留原 `PB_ENCRYPTION_KEY`。发行包的 `RENEWLET_IMAGE` 已固定为候选版，不依赖未来的latest。

<a id="一键安装"></a>

### Docker一键脚本

已安装Docker Compose v2的Linux主机，可在空目录执行：

```bash
mkdir -p subnest && cd subnest
curl -fsSL https://raw.githubusercontent.com/zxyszx/subnest/v0.3.133-rc.4/deploy/docker-deploy.sh -o docker-deploy.sh
RENEWLET_RAW_BASE=https://raw.githubusercontent.com/zxyszx/subnest/v0.3.133-rc.4/deploy bash docker-deploy.sh
sed -i.bak 's#^RENEWLET_IMAGE=.*#RENEWLET_IMAGE="ghcr.io/zxyszx/subnest:0.3.133-rc.4"#' .env
RENEWLET_RAW_BASE=https://raw.githubusercontent.com/zxyszx/subnest/v0.3.133-rc.4/deploy bash docker-deploy.sh --start
```

上面的第一次运行只准备文件和密钥，固定候选镜像后第二次才启动。后续稳定版安装可使用main分支脚本，其默认通道为稳定版latest。

### 一键二进制安装（最轻量）

Debian/Ubuntu + systemd，以独立系统用户运行，支持amd64/arm64：

```bash
curl -fsSL https://github.com/zxyszx/subnest/releases/download/v0.3.133-rc.4/install.sh -o subnest-install.sh
sudo bash subnest-install.sh install 0.3.133-rc.4
sudo systemctl status subnest --no-pager
```

脚本校验发行包SHA-256并配置开机自启。程序在 `/opt/subnest/current/renewlet`，配置在 `/etc/subnest/subnest.env`，数据在 `/var/lib/subnest`。默认监听 `127.0.0.1:3000`，通过反向代理或SSH隧道访问 `/setup`；无需开放后端公网端口。

### 1Panel/OpenResty反向代理

两种安装均支持1Panel。创建网站并配置HTTPS，把同域请求反代到应用3000端口；设置 `APP_URL=https://你的域名`。二进制在宿主机，Docker可映射到宿主机端口。

**OpenResty若运行在隔离容器内，127.0.0.1指向代理容器自身，不能直接作为宿主机应用地址。** 应使用可达的宿主机网关或同一Docker网络中的服务名，并限制端口访问。详细网络、代理头、上传和502排查见[安装与1Panel指南](docs/install-and-1panel.zh-CN.md)。

1Panel实际安装验收尚未完成，不能把配置说明视为已在你的服务器验证。

## 升级、备份和卸载

升级前停止服务，备份完整数据、资产和原配置密钥。业务ZIP不是数据库灾备，程序回退也不会回退数据库迁移。

Docker在原安装目录执行：

```bash
docker compose stop
tar -czf "subnest-backup-$(date +%F-%H%M%S).tgz" .env docker-compose.yml data
# 候选版使用明确版本，不要改成latest：
sed -i.bak 's#^RENEWLET_IMAGE=.*#RENEWLET_IMAGE="ghcr.io/zxyszx/subnest:0.3.133-rc.4"#' .env
docker compose pull
docker compose up -d
docker compose ps
```

稳定版提升后才可改用 `ghcr.io/zxyszx/subnest:0.3.133`。自定义env/Compose/数据路径时，备份与管理命令使用你实际的路径。

二进制安装：

```bash
sudo systemctl stop subnest
sudo tar -czf "/root/subnest-backup-$(date +%F-%H%M%S).tgz" /etc/subnest /var/lib/subnest /opt/subnest
sudo bash subnest-install.sh update 0.3.133-rc.4
sudo systemctl status subnest --no-pager
```

如果更新失败，先检查 `journalctl -u subnest` 和原配置；安装器尝试回退旧程序，但数据库需要时应从完整备份恢复。升级成功后刷新网页。

Docker停止/卸载服务用 `docker compose down`，保留 `.env` 和 `data/`；二进制服务卸载用 `sudo bash subnest-install.sh uninstall`，保留配置和业务数据。不要把删除数据目录当成普通卸载步骤。

## 常用命令

```bash
docker compose ps
docker compose logs -f
docker compose down
```

常用 `.env` 配置：

| 变量 | 用途 |
| --- | --- |
| `PORT` | 对外端口，默认 `3000`。 |
| `RENEWLET_IMAGE` | Docker 镜像，默认 `ghcr.io/zxyszx/subnest:latest`。 |
| `TZ` | 日志时区；提醒使用每个用户设置的时区。 |
| `PB_ENCRYPTION_KEY` | 敏感设置加密密钥，部署后不要更换。 |
| `CRON_SECRET` | 外部 Cron 请求使用的 Bearer 密钥。 |
| `RENEWLET_DEMO_MODE` | 是否开启演示模式，默认 `false`。 |
| `RENEWLET_CUSTOM_HEAD_HTML` | 可选的自定义 `<head>` 内容，默认留空。 |
| `NOTIFICATION_SCHEDULER_ENABLED` | 是否启用内置通知调度器，默认 `true`。 |
| `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` | Docker 服务端发出 HTTP(S) 请求时推荐使用的代理变量。 |

完整 Docker 环境变量模板见 `.env.example`。

### 上游代理

Docker 服务端发出的 HTTP(S) 请求需要代理时，在 `.env` 中配置：

```env
HTTP_PROXY="http://host.docker.internal:7890"
HTTPS_PROXY="http://host.docker.internal:7890"
NO_PROXY="localhost,127.0.0.1,.local"
```

默认使用大写变量。小写备选名为 `http_proxy`、`https_proxy` 和 `no_proxy`。不要同时配置大小写两组变量；两组同时存在时，Go 优先读取大写值。

代理运行在宿主机时，请填写容器可以访问的地址，不要使用 `localhost` 或 `127.0.0.1`。修改后重新创建容器：

```bash
docker compose up -d --force-recreate
```

### 自定义 Head HTML

需要接入 [Microsoft Clarity](https://learn.microsoft.com/zh-cn/clarity/setup-and-installation/clarity-setup) 等第三方服务时，把服务商提供的 `<head>` 代码原样填入 `RENEWLET_CUSTOM_HEAD_HTML`。Docker `.env` 中的多行代码用单引号包裹。

只添加你信任的代码，它可以访问 Renewlet 页面中的数据。修改后，部署后需重启容器。

## 截图

<table>
  <tr>
    <td width="50%">
      <strong>AI 识别订阅</strong><br>
      <img src="./docs/screenshots/renewlet-ai-recognition-zh.png" alt="Renewlet 中文 AI 识别订阅弹窗，展示从文本内容生成可编辑订阅草稿前的输入态">
    </td>
    <td width="50%">
      <strong>公开订阅状态页</strong><br>
      <img src="./docs/screenshots/renewlet-public-status-zh.png" alt="Renewlet 中文公开订阅状态页，展示公开订阅汇总、价格和订阅卡片">
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>订阅清单</strong><br>
      <img src="./docs/screenshots/renewlet-subscriptions-zh.png" alt="Renewlet 中文订阅清单，展示筛选、标签、状态和服务 Logo">
    </td>
    <td width="50%">
      <strong>统计分析</strong><br>
      <img src="./docs/screenshots/renewlet-statistics-zh.png" alt="Renewlet 中文统计页面，展示预算、分类支出和付款方式图表">
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>续费日历</strong><br>
      <img src="./docs/screenshots/renewlet-calendar-zh.png" alt="Renewlet 中文续费日历，展示月度续费事件和预计支出">
    </td>
    <td width="50%">
      <strong>通知设置</strong><br>
      <img src="./docs/screenshots/renewlet-notifications-zh.png" alt="Renewlet 中文通知设置，展示通知渠道和邮件配置">
    </td>
  </tr>
</table>

### 移动端

<table>
  <tr>
    <td width="50%">
      <strong>移动端订阅列表</strong><br>
      <img src="./docs/screenshots/renewlet-subscriptions-h5-zh.png" alt="Renewlet 中文 H5 订阅列表，展示移动端筛选区、订阅卡片、Logo、价格和标签">
    </td>
    <td width="50%">
      <strong>移动端通知方式</strong><br>
      <img src="./docs/screenshots/renewlet-notifications-h5-zh.png" alt="Renewlet 中文 H5 通知方式，展示邮件通知渠道和 SMTP 邮件配置">
    </td>
  </tr>
</table>

## 贡献

欢迎提交 issue、文档修正、测试或 pull request。较大的变更请先开 issue，说明目标、使用场景和大致方案。

## 来源与许可证

SubNest 基于 [Renewlet](https://github.com/zhiyingzzhou/renewlet) 开发，保留原项目作者与贡献者的 MIT 许可和版权声明。SubNest 的合租功能、界面与发布版本由本仓库独立维护，不自动同步或安装 Renewlet 的版本。

本项目基于 [MIT License](LICENSE) 开源。
