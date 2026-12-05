# 班序服务器部署指南

适用于 v1.18.0 及以上。建议 Debian / Ubuntu、受维护的 Node.js LTS、HTTPS 反向代理。应用只运行一个实例，JSON 数据目录不得由多个进程同时写入。

## GitHub Actions 发布镜像

[发布工作流](../.github/workflows/docker.yml)先执行 `npm run check` 和 `npm test`，再为 Linux AMD64 和 ARM64 构建镜像。推送到 `main` 时发布 `latest`，推送包含此工作流的 `vX.Y.Z` 标签时发布对应版本，两种情况都会发布 `sha-<完整提交 SHA>`。拉取请求只执行测试和构建。

在 Docker Hub 创建 `banxu` 仓库后，到 GitHub 仓库的 **Settings → Secrets and variables → Actions** 添加：

- `DOCKERHUB_USERNAME` 填写 Docker Hub 用户名，可存入 **Variables** 或 **Secrets**。两处都设置时优先使用 **Variables**。
- **Secrets** 中的 `DOCKERHUB_TOKEN`，填写有读写权限的 Docker Hub 访问令牌。令牌只存放在 GitHub Actions Secret 中。

配置完成后，可在 **Actions → Build and publish Docker image → Run workflow** 中选择 `main` 发布首个镜像。缺少发布凭据时，工作流仍运行测试和构建，并在日志中提示跳过发布。

镜像名称为 `<Docker Hub 用户名>/banxu`。部署私有镜像的服务器需先登录 Docker Hub。镜像只包含应用及运行环境，排班数据通过服务器的数据卷持久化。

已发布镜像可用仓库中的 [compose.dockerhub.yaml](../compose.dockerhub.yaml) 直接启动。应用在容器内以 `root` 用户运行，文件所在目录会挂载为数据目录。在常规 rootful Docker 上可以使用 root 所有的部署目录。

```bash
docker compose -f compose.dockerhub.yaml up -d --pull always
docker compose -f compose.dockerhub.yaml logs banxu
```

首次创建数据库时，排班库为空，日志会输出账号 `admin` 的随机初始密码。之后沿用数据库里的账号和排班数据。初始密码会保留在首次启动的日志中，请妥善保管日志并在登录后修改密码。

## Docker Compose（推荐）

安装 Docker Engine 和 Compose 插件（[官方文档](https://docs.docker.com/engine/install/)，按服务器系统选择），上传项目目录至 `/opt/banxu`，不要把真实 `data/` 或 `.env` 提交到 Git。

```bash
cd /opt/banxu
cp .env.example .env
chmod 600 .env
nano .env
docker compose up -d --build
docker compose ps
curl -f http://127.0.0.1:3000/healthz
```

可在 `.env` 中通过 `ADMIN_PASSWORD` 指定独立的 12–200 字符管理员初始密码。留空时，应用在首次创建数据库时生成随机密码并写入启动日志，可用 `docker compose logs banxu` 查看。已创建账号的密码由数据库保存。`BANXU_PORT` 可修改宿主机端口，容器内仍为3000。Compose 将端口映射到宿主机回环地址，浏览器远程访问使用 HTTPS 反向代理。

### Nginx HTTPS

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
    client_max_body_size 2m;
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

环境文件可留空，首次启动生成的随机密码可用 `journalctl -u banxu` 查看。也可通过 `ADMIN_PASSWORD` 指定初始密码，例如：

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

从 Windows 迁移前停止原服务，完整备份 `data` 目录。若仍使用初始管理员密码，先在原系统修改密码再迁移。最重要的数据是 `schedule.json`，可选的 `holiday-cache.json` 是节假日缓存。复制后账号、权限及全部日历会保留；会话不会迁移。

Docker 迁移：在服务器预备目录 `./migration/` 中放置上述文件，先停止服务；执行以下命令，仅在确认目标是正确实例、已备份现有数据并决定覆盖时操作。

```bash
docker compose stop banxu
docker compose run --rm --no-deps -T -v "$PWD/migration:/migration:ro" banxu sh -c 'cp /migration/schedule.json /app/data/schedule.json && chmod 600 /app/data/schedule.json'
# 如确实存在节假日缓存，再复制该文件：
docker compose run --rm --no-deps -T -v "$PWD/migration:/migration:ro" banxu sh -c 'cp /migration/holiday-cache.json /app/data/holiday-cache.json && chmod 600 /app/data/holiday-cache.json'
docker compose up -d
```

迁移文件需允许容器读取。裸机部署可在停止服务后复制到 `/var/lib/banxu`，设置 `banxu:banxu` 所有权和 `0600` 权限，再启动服务。

生产模式默认启用每日备份，本地模式默认关闭；系统所有者可在「系统设置 → 数据备份」切换，设置保存在 `backup-settings.json`。启动及每小时按 UTC 日期检查，当日已有未加密快照则不重复生成。网页快照位于数据目录 `snapshots/`，包含完整排班数据库（不含可重新同步的节假日缓存），支持可选密码加密、下载及恢复。自动快照不加密。网页恢复需要当前登录密码及确认，恢复前创建加密安全快照，成功后所有会话失效。历史不会自动删除，应定期复制到受保护存储并检查空间。

命令行手动备份（独立于网页快照，保存至 `backups/<UTC时间>/`，包含 `.complete` 标记才表示完成）：

```bash
docker compose exec banxu node backup.js
# 裸机部署替代命令：
sudo -u banxu env SCHEDULE_DATA_DIR=/var/lib/banxu node /opt/banxu/backup.js
```

恢复时先停止服务、导出现有数据的副本，再选择已验证的历史快照，按上述迁移流程替换数据文件，之后启动并核对人员、日历及规则。不要直接使用编辑器修改运行中的 JSON。Docker 更新使用 `docker compose up -d --build` 并保留命名卷；不要删除数据卷。

## 运维和限制

- `docker compose logs -f banxu` 查看日志；生产模式记录 API 写操作的时间、路由、状态和操作者账号 ID，不记录请求正文、密码或 Cookie。日志应限制访问并定期归档。
- `/healthz` 是无敏感业务数据的进程健康检查；不代表智能排班求解一定可行。
- JSON 写入采用临时文件原子重命名；现有快照校验仍生效。仅支持单实例服务，长时间同步求解可能让其他请求短暂等待。不要开启 Node.js 多进程或多容器同时写入同一数据目录。
- SQLite 迁移和多进程/多副本并发属于后续独立升级，需要先验证全部排班数据无损迁移，目前不在此版本中强制切换。
- 本地 Windows 运行方式保持不变。仅 `NODE_ENV=production` 启用生产安全策略及自动备份；无需为本地版本启用 HTTPS。
