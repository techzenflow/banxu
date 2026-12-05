# 班序服务器部署指南

建议在 Debian 或 Ubuntu 上使用 Docker Compose 和 HTTPS 反向代理。应用只运行一个实例，JSON 数据目录必须由单个进程写入。直接运行源码时建议使用 Node.js 24 LTS，与正式 Docker 镜像和 GitHub Actions 一致。

## 使用已发布的 Docker 镜像

正式镜像为 `techzenflow/banxu`，支持 Linux AMD64 和 ARM64。新部署时，在专用目录下载发布用的 Compose 文件并启动。

```bash
curl -fLO https://raw.githubusercontent.com/techzenflow/banxu/main/compose.dockerhub.yaml
docker compose -f compose.dockerhub.yaml up -d --pull always
docker compose -f compose.dockerhub.yaml logs banxu
```

发布用的 [compose.dockerhub.yaml](../compose.dockerhub.yaml) 固定镜像版本，将 Compose 文件所在目录挂载到容器的 `/app/data`，以 `root` 运行容器，并将端口绑定到服务器的 `127.0.0.1:3000`。在原 Compose 文件所在目录备份后执行升级。固定版本的部署先修改 `image` 标签，使用 `latest` 的部署直接执行上面的启动命令。已有部署如使用 `docker-compose.yaml` 等其他文件名，命令中的 `-f` 要指定实际文件。

首次创建数据库时，排班库为空，日志会输出账号 `admin` 的随机初始密码。之后沿用数据库里的账号和排班数据。初始密码会保留在首次初始化的日志中，请妥善保管日志并在登录后修改密码。

源码用的 [compose.yaml](../compose.yaml) 通过 `build: .` 构建，并使用 `banxu-data` 命名卷。该文件会读取 `.env` 中的 `BANXU_PORT` 和 `ADMIN_PASSWORD`。发布用的 `compose.dockerhub.yaml` 使用固定的端口映射和首次随机密码设置，调整端口时直接修改该文件的宿主机映射，同时修改 Nginx 的上游端口。切换两份文件时，按下方的数据迁移说明迁移原有数据。

## GitHub Actions 发布镜像

[发布工作流](../.github/workflows/docker.yml)会在推送 `main` 或开拉取请求时并行运行应用测试和跨月排班回归。推送与 `package.json` 版本一致的 `vX.Y.Z` Git 标签时，测试通过后构建镜像，并同时发布版本标签和 `latest`。

需要发布到自己的 Docker Hub 仓库时，先建立 `banxu` 仓库，再到 GitHub 仓库的 **Settings → Secrets and variables → Actions** 配置以下两项。

- `DOCKERHUB_USERNAME` 填写 Docker Hub 用户名，可存入 **Variables** 或 **Secrets**。两处都设置时优先使用 **Variables**。
- **Secrets** 中的 `DOCKERHUB_TOKEN` 填写有读写权限的 Docker Hub 访问令牌。

Docker Hub 首页只保留班序简介和 GitHub 项目链接。将 [Docker Hub 首页文档](dockerhub.md) 的修改推送到 `main` 后，[首页同步工作流](../.github/workflows/dockerhub-overview.yml)会单独更新首页，无需构建镜像。若镜像推送令牌没有编辑仓库介绍的权限，可为同步工作流配置具备该权限的 `DOCKERHUB_DESCRIPTION_TOKEN`。

## Nginx HTTPS

将域名解析到服务器，先申请可信 TLS 证书。以下域名、端口及证书路径须替换成实际值。可在 `/etc/nginx/sites-available/banxu` 建立配置并启用。

```nginx
server {
    listen 80;
    server_name schedule.example.com;
    return 301 https://schedule.example.com$request_uri;
}
server {
    listen 443 ssl;
    server_name schedule.example.com;
    ssl_certificate /etc/letsencrypt/live/schedule.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/schedule.example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    client_max_body_size 32m;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }
}
```

```bash
sudo nginx -t
sudo systemctl reload nginx
```

生产模式会发送 Secure、HttpOnly、SameSite=Strict 的会话 Cookie。必须通过 HTTPS 登录。`TRUST_PROXY=1` 仅允许在后端不可直接被不可信客户端访问、Nginx 覆盖 `X-Real-IP` 的可信反代拓扑中使用；不得将容器端口发布到公网。只开放必要的 HTTPS/HTTP 及受限 SSH 端口。建议优先通过企业 VPN 或 IP 白名单限制访问。

## 裸机 Node.js + systemd

安装受维护的 Node.js LTS 和 Nginx。将项目上传至 `/opt/banxu`；执行 `node -v`，确认 Node.js 版本。应用没有外部 npm 依赖。

```bash
sudo useradd --system --no-create-home banxu
sudo install -d -o banxu -g banxu -m 700 /var/lib/banxu
sudo install -d -m 700 /etc/banxu
sudo nano /etc/banxu/banxu.env
sudo chmod 600 /etc/banxu/banxu.env
```

环境文件可留空，首次启动生成的随机密码可用 `journalctl -u banxu` 查看。也可通过 `ADMIN_PASSWORD` 为生产环境首次初始化指定 12–200 字符的独立密码。例如下方的占位值需替换为实际密码。

```dotenv
ADMIN_PASSWORD=replace-with-your-own-strong-password
```

创建 `/etc/systemd/system/banxu.service`：

```ini
[Unit]
Description=Banxu Schedule Management
After=network.target

[Service]
Type=simple
User=banxu
WorkingDirectory=/opt/banxu
ExecStart=/usr/bin/node /opt/banxu/server.js
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3000
Environment=TZ=Asia/Shanghai
Environment=TRUST_PROXY=1
Environment=SCHEDULE_DATA_DIR=/var/lib/banxu
EnvironmentFile=/etc/banxu/banxu.env
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/banxu
UMask=0077

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now banxu
sudo systemctl status banxu
journalctl -u banxu -n 50
```

确保代码文件可由服务账号读取，`ExecStart` 使用服务器实际的 Node.js 路径。Nginx 配置与上文相同。

## 数据迁移与恢复

迁移前停止原服务，备份原数据目录或卷。通过 `schedule.json` 迁移账号、原密码、权限和全部日历，迁移后需重新登录。需要保留节假日缓存时一并复制 `holiday-cache.json`。备份文件、保留设置和审计日志分别存于 `snapshots/`、`backup-settings.json` 和 `audit/`，可按需另行归档。运行锁文件 `server.lock` 和 `server.lock.recovery` 无需迁移。

Docker 迁移：在服务器预备目录 `./migration/` 中放置上述文件，先停止服务；执行以下命令，仅在确认目标是正确实例、已备份现有数据并决定覆盖时操作。

```bash
docker compose -f compose.dockerhub.yaml stop banxu
docker compose -f compose.dockerhub.yaml run --rm --no-deps -T -v "$PWD/migration:/migration:ro" banxu sh -c 'cp /migration/schedule.json /app/data/schedule.json && chmod 600 /app/data/schedule.json'
# 存在节假日缓存时再运行以下命令
docker compose -f compose.dockerhub.yaml run --rm --no-deps -T -v "$PWD/migration:/migration:ro" banxu sh -c 'cp /migration/holiday-cache.json /app/data/holiday-cache.json && chmod 600 /app/data/holiday-cache.json'
docker compose -f compose.dockerhub.yaml up -d
```

迁移文件需允许容器读取。裸机部署可在停止服务后复制到 `/var/lib/banxu`，设置 `banxu:banxu` 所有权和 `0600` 权限，再启动服务。

系统所有者可在「系统设置 → 管理备份」创建手动快照，成功后浏览器自动下载，服务器副本保存在数据目录 `snapshots/`。历史备份按页查看，下载新旧备份时文件名都会带 `banxu-` 前缀。快照支持密码加密。

网页快照及恢复前的安全副本默认在服务器保留 7 天。保留设置支持 0–3650 天，填 0 可长期保留。服务每小时按快照文件名中的时间戳清理超期文件，旧版快照使用相同规则。已下载的文件和命令行手动备份独立保存。

创建备份时选择登录账号、默认团队日历或附加日历。团队日历包含人员、班次、排班、日期备注、换班及智能排班规则。附加日历包含个人日历和额外团队日历、归属和共享关系。迁移到另一台服务器时，可同时备份账号和附加日历以保留这些关系。单独恢复账号或附加日历时，系统会核对依赖账号，校验失败时保留现有数据。

恢复只覆盖备份包含的范围，需要当前登录密码和覆盖确认。恢复前自动保存加密的全库安全备份，恢复成功后所有会话失效。日常备份由系统所有者发起。节假日缓存和审计日志不属于网页快照。

命令行手动备份（独立于网页快照，保存至 `backups/banxu-<UTC时间>/`，包含 `.complete` 标记才表示完成）：

```bash
docker compose -f compose.dockerhub.yaml exec banxu node backup.js
# 裸机部署替代命令：
sudo -u banxu env SCHEDULE_DATA_DIR=/var/lib/banxu node /opt/banxu/backup.js
```

手动替换数据库文件时，先停止服务并导出当前数据副本，再按上述迁移流程替换数据文件，之后启动并核对人员、日历及规则。Docker 更新时保留原部署目录和数据挂载。

## 运维和限制

- 生产环境记录登录成功与失败、授权拒绝、调班及其他写操作，以及备份列表／创建／下载／恢复。系统所有者可在「系统设置 → 查看日志」按日期分页浏览，日志查看操作也会被记录。原始输出可用 `docker compose -f compose.dockerhub.yaml logs -f banxu` 查看，审计事件同时按 UTC 日期写入数据目录的 `audit/audit-YYYY-MM-DD.jsonl`。
- 审计日志参考 [OWASP 应用日志指南](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)。审计记录不采集密码、Cookie、请求正文和查询字符串。文件保留期默认 365 天，可通过 `AUDIT_RETENTION_DAYS` 调为 1–3650 天；本地模式可设 `AUDIT_LOG=1` 开启。日志只供运维访问，机构可按适用要求配置留存和集中归档。
- `/healthz` 返回服务状态和后台版本。登录页和工作台页脚也显示后台版本。
- JSON 写入采用临时文件原子重命名；现有快照校验仍生效。仅支持单实例服务，长时间同步求解可能让其他请求短暂等待。不要开启 Node.js 多进程或多容器同时写入同一数据目录。
- SQLite 迁移和多进程/多副本并发属于后续独立升级，需要先验证全部排班数据无损迁移，目前不在此版本中强制切换。
- 本地 Windows 版可继续使用本机 HTTP。仅 `NODE_ENV=production` 启用生产安全策略。
