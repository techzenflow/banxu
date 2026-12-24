# 班序服务器部署指南

建议在 Debian 或 Ubuntu 上使用 Docker Compose 和 HTTPS 反向代理。应用只运行一个实例，JSON 数据目录必须由单个进程写入。直接运行源码时建议使用 Node.js 24 LTS，与正式 Docker 镜像和 GitHub Actions 一致。

## 使用已发布的 Docker 镜像

正式镜像为 `techzenflow/banxu`，基于 Alpine，支持 Linux AMD64 和 ARM64。容器基础系统的变化不要求更换宿主机系统或数据挂载。需要回退到上一个 Debian 版时，可将镜像固定为 `techzenflow/banxu:v1.21.46`。在专用部署目录下载 [docker-compose.yml](../docker-compose.yml)。该文件使用 `latest`、映射宿主机 3000 端口，并把数据保存在 `./banxu_data`。

```bash
docker compose up -d --pull always
docker compose logs banxu
```

镜像以 `root` 运行，容器的数据目录是 `/app/data`。升级时在原部署目录先备份数据并沿用已有挂载。固定版本的部署先修改 `image` 标签，使用 `latest` 的部署直接执行上面的启动命令。

已有部署可以沿用原文件名。目录中有多份配置或使用自定义文件名时，用 `docker compose -f 文件名` 指定实际配置。

使用上述配置且挂载的数据目录没有 `schedule.json` 时，班序会创建空排班库，并在日志中输出 `admin` 的随机初始密码。密码长 16 个字符，包含大小写字母、数字和符号。已有数据库时沿用原账号和密码。请妥善保管包含初始密码的启动日志，并在登录后修改密码。

旧部署如果使用命名卷或其他挂载目录，切换到 `./banxu_data` 前，请按下方说明迁移原有数据。

## v1.21.33 排班日期跳转年月

无需迁移。在测试日历选择连续起点后，点「跳转年月」直接切到下一年一月，检查起点提示保留以及首尾日期正确。单批仍最多 93 天，超限时不改变已选日期。

## v1.21.32 新建排班改为同一个日期选择器

无需迁移。用测试日历打开「新建排班」，在「排班日期」下添加一个跨月连续范围，再点选一个零散日期并取消其中一天。检查选中日期与最终新增记录一致，且多天不会改动已有记录；只剩一天时仍可调整当天排班。

## v1.21.31 手动排班统一日期选择

无需迁移。用测试日历检查「新建排班」中的单日、连续日期和勾选日期。用两人分别选不同班次，跨月勾选两个不连续日；确认只新增勾选日。遇到任何人的已有排班或跨夜重叠时，应整批不保存。

## v1.21.30 我的班表到点自动更新

无需迁移。用已绑定的测试账号打开「我的班表」，在班次开始、结束和跨过设备本地午夜时检查显示，无需手动刷新。切到其他页面或将标签页挂到后台不会继续定时请求。

## v1.21.26 手机日历顶部

无需迁移。用手机确认先看到班表，点「更多」能打开原有概览、检查、打印和导出，点「筛选」能切换日历视图；桌面仍使用原有按钮。

## v1.21.25 手动排班

无需迁移。用测试日历验证「新建排班 → 一人多天」能保存跨月、不连续的日期；如果其中一天已有排班或时段冲突，整批不写入。多人排班可继续调整单日或批量新增连续日期，仅保留顶部的主「新建排班」按钮。

## v1.21.24 默认日历

无需迁移数据。在「我的日历」可对有访问权限的任意日历点「设为默认」；用同一账号重新登录时，应打开所选日历。已登录时切换日历再刷新，应保留当前日历。撤销默认共享日历的访问后，重新登录会打开另一可用日历，没有可用日历时进入「我的日历」。从 v1.23.0 开始，首次部署不创建默认日历。旧版有数据的团队共享日历继续保留，由系统所有者在「我的日历」设置共享或删除。未手动设置的账号沿用原来的日历选择行为。

从 v1.24.0 开始，所有账号使用同一个「新建日历」入口。请从受邀人可以访问的站点地址生成链接。受邀人必须已有本站账号，登录并确认后才能加入。链接单次有效，有效期 24 小时。系统备份不包含未使用的邀请链接，恢复系统数据后请重新生成链接。

## v1.21.23 日历布局与工作台入口

无需迁移数据。手机和桌面新登录应进入「排班日历」；从菜单第二项或手机顶栏打开「我的班表」，刷新应留在当前页面。打开「排班日历」时不再出现统计卡；点击「排班概览」可查看四项统计，关闭后保留当前视图与筛选。

## v1.21.22 界面与加载优化

沿用原 Compose 配置和数据目录，不改变 Docker 基础镜像，不需迁移数据。上线后在手机和桌面检查中文年月、切换月份和换班详情。生产环境的公开 HTML、脚本和样式支持 gzip；浏览器再次访问未改变的文件时可直接使用缓存。登录和排班接口不采用这项压缩，已有反代配置无需为此调整。

## v1.21.21 手机端我的班表

升级时沿用已有 Compose 文件和数据目录，无需手动迁移。旧账号不会按名字自动绑定。用测试账号验收：管理员切换到目标日历，在「我的日历 → 当前日历 → 绑定排班人员」明确对应关系，然后用手机登录测试账号，核对今天、下次上班及本周班次。

个人班表汇总有权限且已绑定的日历，按设备日期与时间显示。今天会显示从昨天跨到今天的夜班；本周按班次开始日期列出。下次上班跳过智能排班中的休息班和「休息」「调休」等常见休假名称；其余无时段班次按该日全天处理。没有记录时显示「未排班」，不等于休息。

绑定随系统备份的「登录账号」模块保存，不随单日历备份迁移。单日历恢复保留目标日历已有且仍有效的绑定。删除人员、撤销日历共享后，相关绑定会解除。绑定本身不改变日历访问权限。

## v1.21.20 单月清理恢复点

- 升级沿用原数据目录，无需迁移；升级前仍建议备份。启动后可通过 `/healthz` 核对运行版本。
- 恢复点与排班一起保存在实例的 `schedule.json`，每个日历最多保留最近 10 个；仅原日历编辑者可查看和恢复。恢复点不包含在网页导出的单日历备份中，不替代独立备份。
- 单月清理才自动创建恢复点；清理全部月份前请先备份。恢复遇到冲突会整次停止，不会覆盖清理后的补排或改动其他月份。

## GitHub Actions 发布镜像

只有推送 `vX.Y.Z` 版本标签才会触发[镜像发布流程](../.github/workflows/docker.yml)。普通分支提交（包括推送 `main`）和拉取请求不会触发这个流程。发布流程先运行 `npm run check` 和 `npm test`，包括应用测试和跨月排班回归；有失败时不构建也不推送镜像。平时可在本地运行同样的检查。

只在推送正式 Git 版本标签时构建，标签必须与 `package.json` 的版本一致。工作流会检查应用与构建配置的变更，先在 AMD64 和 ARM64 测试候选 Alpine 镜像，通过后再将同一镜像指向正式版本标签、`latest` 和 `alpine-latest`。仅推送 `main` 不构建、不发布。

需要发布到自己的 Docker Hub 仓库时，先建立 `banxu` 仓库，再到 GitHub 仓库的 **Settings → Secrets and variables → Actions** 配置以下两项。

- `DOCKERHUB_USERNAME` 填写 Docker Hub 用户名，可存入 **Variables** 或 **Secrets**。两处都设置时优先使用 **Variables**。
- **Secrets** 中的 `DOCKERHUB_TOKEN` 填写有读写权限的 Docker Hub 访问令牌。

Docker Hub 首页只保留班序简介和 GitHub 项目链接。将 [Docker Hub 首页文档](dockerhub.md) 的修改推送到 `main` 后，[首页同步工作流](../.github/workflows/dockerhub-overview.yml)会单独更新首页，无需构建镜像。若镜像推送令牌没有编辑仓库介绍的权限，可为同步工作流配置具备该权限的 `DOCKERHUB_DESCRIPTION_TOKEN`。

## Nginx HTTPS

如果 Nginx 与班序在同一台服务器，可将 Compose 中的 `"3000:3000"` 改为 `"127.0.0.1:3000:3000"`，让流量通过 Nginx 进入。需要记录反向代理转发的客户端地址时，可在这种回环部署下为容器设置 `TRUST_PROXY: "1"`，并使用下方覆盖 `X-Real-IP` 的配置。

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
docker compose stop banxu
docker compose run --rm --no-deps -T -v "$PWD/migration:/migration:ro" banxu sh -c 'cp /migration/schedule.json /app/data/schedule.json && chmod 600 /app/data/schedule.json'
# 存在节假日缓存时再运行以下命令
docker compose run --rm --no-deps -T -v "$PWD/migration:/migration:ro" banxu sh -c 'cp /migration/holiday-cache.json /app/data/holiday-cache.json && chmod 600 /app/data/holiday-cache.json'
docker compose up -d
```

迁移文件需允许容器读取。裸机部署可在停止服务后复制到 `/var/lib/banxu`，设置 `banxu:banxu` 所有权和 `0600` 权限，再启动服务。

跨账号或跨服务器复制日历，请在「我的日历」导出日历 JSON，再由目标账号在「我的日历」导入。导入会创建独立日历，不需要源账号或原服务器密钥。文件包含明文排班数据，最大导入大小为 32 MB，请确保反向代理允许相应大小的请求。

用户可在「设置 → 数据备份」手动备份自己有编辑权限的日历。创建后浏览器自动下载，服务器副本保存在数据目录 `snapshots/`。历史按页查看，下载文件名带 `banxu-` 前缀。快照支持密码加密。

首次部署和服务重启均不会创建备份。旧版 `AUTO_BACKUP` 设置已停用。

网页快照及恢复前的安全副本默认在服务器保留 7 天。保留设置支持 0–3650 天，填 0 可长期保留。服务每小时按快照文件名中的时间戳清理超期文件，旧版快照使用相同规则。已下载的文件和命令行手动备份独立保存。

单日历备份包含人员、班次、排班、日期备注、换班及智能排班规则。系统所有者还可按模块备份登录账号、旧版原团队日历（如有）或全部自建日历。迁移到另一台服务器时，可同时备份账号和附加日历以保留日历归属和共享关系。单独恢复账号或附加日历时，系统会核对依赖账号，校验失败时保留现有数据。

恢复需要当前登录密码和覆盖确认。从历史记录恢复单日历备份时，需要有原日历的编辑权限。上传单日历备份文件时，可指定任何有编辑权限的目标日历，即使原日历由其他账号管理。普通用户需要使用本实例下载的原始文件。系统先为目标日历保存一份加密安全备份，并保留登录会话。迁移实例时如需继续验证已下载文件，可随数据目录迁移 `backup-signing.key`，并限制该文件的访问权限。恢复系统备份只允许系统所有者操作，恢复前会创建加密全库安全备份，完成后所有会话失效。节假日缓存和审计日志不属于网页快照。

命令行手动备份（独立于网页快照，保存至 `backups/banxu-<UTC时间>/`，包含 `.complete` 标记才表示完成）：

```bash
docker compose exec banxu node backup.js
# 裸机部署替代命令：
sudo -u banxu env SCHEDULE_DATA_DIR=/var/lib/banxu node /opt/banxu/backup.js
```

手动替换数据库文件时，先停止服务并导出当前数据副本，再按上述迁移流程替换数据文件，之后启动并核对人员、日历及规则。Docker 更新时保留原部署目录和数据挂载。

## 运维和限制

- 生产环境记录登录成功与失败、授权拒绝、调班及其他写操作，以及备份列表／创建／下载／恢复。系统所有者可在「设置 → 审计日志」按日期分页浏览，日志查看操作也会被记录。原始输出可用 `docker compose logs -f banxu` 查看，审计事件同时按 UTC 日期写入数据目录的 `audit/audit-YYYY-MM-DD.jsonl`。
- 审计日志参考 [OWASP 应用日志指南](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)。审计记录不采集密码、Cookie、请求正文和查询字符串。文件保留期默认 365 天，可通过 `AUDIT_RETENTION_DAYS` 调为 1–3650 天；本地模式可设 `AUDIT_LOG=1` 开启。日志只供运维访问，机构可按适用要求配置留存和集中归档。
- `/healthz` 返回服务状态和后台版本。登录页和工作台页脚也显示后台版本。
- JSON 写入采用临时文件原子重命名；现有快照校验仍生效。仅支持单实例服务，长时间同步求解可能让其他请求短暂等待。不要开启 Node.js 多进程或多容器同时写入同一数据目录。
- SQLite 迁移和多进程/多副本并发属于后续独立升级，需要先验证全部排班数据无损迁移，目前不在此版本中强制切换。
- 本地 Windows 版可继续使用本机 HTTP。仅 `NODE_ENV=production` 启用生产安全策略。
