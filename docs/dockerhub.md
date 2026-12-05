# 班序 · 排班日程管理

班序面向团队值班和排班管理，支持团队和个人日历、手动排班、智能排班、换班记录、实际排班检查、按范围备份和操作审计。镜像由 GitHub Actions 构建，支持 Linux AMD64 和 ARM64。

## Docker Compose 部署

在专用数据目录中下载该版本的 Compose 文件并启动：

```bash
curl -fLO https://raw.githubusercontent.com/techzenflow/banxu/v1.21.2/compose.dockerhub.yaml
docker compose -f compose.dockerhub.yaml up -d
docker compose -f compose.dockerhub.yaml logs banxu
```

首次启动会生成空排班库和 `admin` 初始密码。密码在首次初始化的启动日志中显示。排班数据、备份和审计日志保存在 Compose 文件所在目录。

容器端口映射到服务器的 `127.0.0.1:3000`。远程访问请通过可信的 HTTPS 反向代理，并通过 HTTPS 地址登录。

正式发布同时更新版本标签和 `latest`，例如 `techzenflow/banxu:v1.21.2`。使用 `latest` 的实例可在原部署目录执行 `docker compose up -d --pull always` 更新。登录页和工作台页脚显示当前后台版本。

系统所有者可通过「管理备份」创建、下载和恢复备份，也可从系统设置进入审计日志。服务器默认保留 7 天的备份副本，可在备份页调整。

- [GitHub 源码](https://github.com/techzenflow/banxu)
- [反向代理、数据迁移和运维说明](https://github.com/techzenflow/banxu/blob/main/docs/deployment.md)
