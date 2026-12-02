# 安装与 1Panel 反向代理

SubNest 只有一套 Go/PocketBase/SQLite 后端，前端嵌入程序。可选 Docker Compose 或 Linux 二进制 + systemd。两种方式均支持同域反向代理，无需另装 Node.js、MySQL 或 Redis。

当前首批发行版为 **v0.3.133-rc.4**。候选版请使用[README安装步骤](../README.zh-CN.md#安装方式)的固定版本附件，避免默认latest安装回旧稳定版；提升稳定版后再使用main脚本和latest通道。

## Docker Compose

按 README 的快速部署下载 Compose 与 .env，生成密钥并启动。也可在 1Panel 的容器编排中使用 deploy/docker-compose.yml，检查宿主机 data 目录的实际位置。

默认发布3000端口。若 OpenResty 与应用共享宿主机网络地址，可在 .env 配置：

```dotenv
BIND_IP=127.0.0.1
PORT=3000
APP_URL=https://subnest.example.com
```

修改环境后使用 `docker compose up -d` 重建容器，使新配置生效。

Docker脚本先校验Compose配置，再拉取镜像并启动。下载失败不会留下半截配置；已有数据库但配置或加密密钥丢失时会停止，需恢复原密钥。请勿用新生成的密钥替代已有数据的密钥。

脚本支持通过 `RENEWLET_COMPOSE_FILE`、`RENEWLET_ENV_FILE` 和 `RENEWLET_DATA_DIR` 指定文件和数据位置。相对路径以执行目录为准；数据目录会保存到所选env文件，后续执行继续使用。自定义Compose/env文件时，后续仍需指定相同文件路径，或使用脚本输出的完整管理命令。更换数据目录需要先迁移原数据并修改配置。

## 一键二进制安装（Debian/Ubuntu + systemd）

准备 curl、tar、openssl、ca-certificates、coreutils、util-linux。服务运行用户为 subnest，不以 root 运行应用；安装和服务管理需要 sudo。在精简的Debian/Ubuntu系统可先执行：

```bash
sudo apt-get update
sudo apt-get install -y curl tar openssl ca-certificates coreutils util-linux
```

```bash
curl -fsSL https://github.com/zxyszx/subnest/releases/download/v0.3.133-rc.4/install.sh -o subnest-install.sh
sudo bash subnest-install.sh install 0.3.133-rc.4
```

上面的命令安装明确指定的候选版本；省略版本时，安装器从本仓库 GitHub Releases 解析最新正式版。支持 amd64、arm64，下载发行包与 checksums.txt 并校验 SHA-256。程序含前端；程序位置 `/opt/subnest/current/renewlet`，配置 `/etc/subnest/subnest.env`，数据 `/var/lib/subnest`。

首次安装默认仅监听 `127.0.0.1:3000`。设置域名：

```bash
sudo nano /etc/subnest/subnest.env
# 修改 APP_URL=https://subnest.example.com
sudo systemctl restart subnest
```

本机检查：

```bash
curl -fsS http://127.0.0.1:3000/api/app/health
sudo systemctl status subnest --no-pager
sudo journalctl -u subnest -n 100 --no-pager
```

在反代启用后访问 `https://subnest.example.com/setup` 创建管理员。此安装默认关闭页面内二进制更新，使用下面的安装器更新，避免与systemd目录保护冲突。

### 更新和卸载

升级前停止服务并备份整个数据和配置目录，PB_ENCRYPTION_KEY 必须随备份保留。推荐写入自己明确选择的备份目录：

```bash
sudo systemctl stop subnest
sudo tar -czf /root/subnest-backup-$(date +%F-%H%M%S).tgz /var/lib/subnest /etc/subnest
sudo systemctl start subnest
sudo bash subnest-install.sh update 0.3.133-rc.4
```

可在update后追加明确版本，例如 `update 0.3.133-rc.4`。重新安装与更新保留已有配置及密钥。启动检查失败时尝试恢复上一版程序；这不能回退已执行的数据库迁移，必要时从完整备份恢复。

```bash
# 卸载systemd服务，保留程序、数据和配置
sudo bash subnest-install.sh uninstall
```

候选版安装器及程序以本次 GitHub Pre-release 附件为准。RC3 已通过公开 GitHub 下载地址在独立 Debian ARM64 环境完成二进制安装、systemd 启动、更新与卸载保留数据验收；Compose ZIP 安装、重复运行保持配置和健康检查也已通过。amd64 包已下载并校验 SHA-256 与架构，尚未实机运行。实际 1Panel 验收仍未完成。

## 1Panel 设置

1. 域名DNS指向服务器；在1Panel安装或启用OpenResty。
2. 网站中创建反向代理站点，使用独立域名，例如 `subnest.example.com`。
3. OpenResty使用宿主机网络且后端在同机时，目标填 `http://127.0.0.1:3000`。
4. 申请或导入证书，启用HTTPS；将应用APP_URL设为同一个HTTPS域名。
5. 保留Host和代理协议头，不缓存动态API、登录、验证码或分享页。上传限制按实际导入/附件大小配置。

代理目录为 `/`，建议使用域名根路径；没有验证 `/subnest/` 等子路径部署。1Panel已生成location时，在现有配置中调整，不要重复添加location。

等价的核心OpenResty配置示例：

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 300s;
    client_max_body_size 64m;
}
```

这些尺寸与超时是配置示例，不代表应用支持所有大小。更改前检查面板当前站点配置，避免覆盖面板管理的HTTPS设置。

### OpenResty 使用隔离容器网络

容器中的127.0.0.1指向该容器，不能直接访问仅绑定宿主机loopback的二进制服务。

- Docker方式：将OpenResty与应用接入可通信的网络并使用实际服务名及端口，或者使用受限的宿主机可达地址。
- 二进制方式：需要时将 `SUBNEST_LISTEN` 改为 `0.0.0.0:3000`，代理使用容器可达的宿主机地址；限制后端端口只允许可信反代访问。
- 不要直接代理0.0.0.0，也不要在无法确认网络模式时照抄某个Docker网关IP。

## 验收

验证域名HTTPS、管理员登录、退出、页面刷新、分享链接域名、验证码页、导入上传及实际使用的通知渠道。遇到502先从反代所在网络检查后端连通性；登录循环先核对Host、X-Forwarded-Proto与APP_URL。

参考：[1Panel网站配置官方文档](https://1panel-dev.github.io/docs/v2/user_manual/websites/website_config_basic/)。以上为兼容部署步骤，不代表已在用户的1Panel服务器实装验证。

## 业务ZIP与数据库备份

会员共享的业务ZIP现包含账号、成员车位、应收账期、支出与资金审计。普通及云备份不包含共享密码；手动选择含密钥/密码的导出后，凭据以明文放入文件，恢复到目标环境时重新加密。验证码链接及上游授权需重新配置。

业务ZIP恢复适合空白账号或新安装，不覆盖目标已有共享账务。当前上限为1000个订阅、8 MiB；超过限制会拒绝导出，不截断数据。200条以上订阅分批恢复，前批成功后不会因末批失败自动回滚整份文件；核对错误后可重试。

系统升级前仍应备份完整数据目录、资产与原配置密钥。业务ZIP不能代替数据库灾备。具体范围和已知限制见[候选版说明](release-notes/v0.3.133-zh.md)。
