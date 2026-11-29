# Image Feed

单用户的图片 / 视频流浏览应用：移动端上下滑动（TikTok 式），点按浮起为玻璃卡片可双指缩放；桌面端带可收起的缩略图栏。后端 Go + SQLite，前端 React + Vite，最终打包为单个 Docker 镜像。

[GitHub](https://github.com/AndreasByrsting/lmageFeed) · [Docker Hub](https://hub.docker.com/repository/docker/andreasgyh/imagefeed)

## 功能

- **异步索引**：启动后后台扫描 `/media`，扫描期间前台即可浏览已扫完的内容（`GET /api/feed` 只返回 `indexed_at IS NOT NULL AND deleted = 0`）。增量比对 `mtime + size`，磁盘上消失的记录标记 `deleted = 1`。
- **三态浏览**：Feed（翻页）→ Focus（浮起玻璃卡片）→ Zoom（`scale > 1`）。Focus 态锁定翻页，退出时销毁覆盖层，手势上下文彻底隔离。
- **排序与范围**：按文件名 / 会话内稳定随机；全局 / 当前文件夹（含子目录）。随机排序用整数 LCG 散列 `((id * 1103515245 + seed) & 0x7FFFFFFF)`，分页不重复；`indexed_at < session_start` 保证索引期间新增内容不插队。
- **路径权限**：`path_rule` 树，支持可见性、路径密码、继承；命中密码路径时 `POST /api/unlock` 校验后写 SQLite session（HttpOnly Cookie）。
- **收藏**：全局单用户收藏。
- **管理后台**：默认密码警告、索引进度、重新扫描、路径规则编辑（可见 / 密码 / 继承）。
- **日间 / 夜间配色**：默认跟随浏览器时间（06:00–18:00 日间，其余夜间），点击右上角按钮可循环切换「自动 → 日间 → 夜间 → 自动」，选择存在 localStorage。
- **缩略图**：`/data/thumbs` 缓存，480px JPEG，低优先级 worker 生成；缩略图未就绪时前端自动重试或回退原图。安装 ffmpeg 后可为视频生成真实首帧。

## 快速开始（Docker）

直接拉取 CI 构建好的镜像（`linux/amd64` + `linux/arm64`）：

```bash
docker run -d --name imagefeed \
  -p 8080:8080 \
  -v /host/photos:/media:ro \
  -v /host/data:/data \
  -e ADMIN_PASSWORD='换成你的密码' \
  andreasgyh/imagefeed:latest
```

本地自己构建：

```bash
docker build -t imagefeed .
docker run -d --name imagefeed \
  -p 8080:8080 \
  -v /host/photos:/media:ro \
  -v /host/data:/data \
  -e ADMIN_PASSWORD='换成你的密码' \
  imagefeed
```

打开 `http://localhost:8080`。

或者用 compose（直接用已发布的镜像）：

```bash
MEDIA_HOST_PATH=/host/photos ADMIN_PASSWORD=xxxx docker compose up -d
```

想本地从源码构建，加 `--build` 即可：`docker compose up -d --build`。

需要视频首帧缩略图时：`docker build --build-arg WITH_FFMPEG=1 -t imagefeed .`

## 构建与发布（GitHub Actions）

`.github/workflows/release.yml` 在 **push 到 `main`** 或推送 `v*` 标签时触发，多架构构建并推送到 Docker Hub：

- 镜像：`${DOCKER_USERNAME}/imagefeed`（Docker Hub：<https://hub.docker.com/repository/docker/andreasgyh/imagefeed>）
- 标签：`latest`（每次 push `main`）、`sha-<short>`、`v1.2.3` / `1.2` / `1`（打 tag 时）
- 平台：`linux/amd64, linux/arm64`（QEMU + Buildx，GHA 层缓存）

仓库 Secrets 需要：

| Secret | 说明 |
| --- | --- |
| `DOCKER_USERNAME` | Docker Hub 用户名 |
| `DOCKERHUB_TOKEN` | Docker Hub Access Token（需 Read & Write） |

也可以在 Actions 页面手动 `Run workflow`，勾选 `with_ffmpeg` 构建带 ffmpeg 的版本。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | `123456` | 管理后台密码；为默认值时每次启动都会打印警告 |
| `MEDIA_ROOT` | `/media` | 媒体根目录（建议只读挂载） |
| `DATA_DIR` | `/data` | SQLite、session、缩略图缓存 |
| `PRELOAD_COUNT` | `3` | 当前项前后预加载的媒体数量 |
| `PORT` | `8080` | 监听端口 |

## 本地开发

```bash
# 前端（带 /api 代理到 127.0.0.1:8080）
cd web && npm install && npm run dev

# 后端
cd server
PORT=8080 DATA_DIR=../.data MEDIA_ROOT=../media ADMIN_PASSWORD=123456 go run ./cmd/server
```

生产构建：`cd web && npm run build`（产物直接写入 `server/internal/web/dist`，由 Go embed 进二进制），再 `cd server && go build ./cmd/server`。

> `server/internal/web/dist/` 里提交的 `index.html` 只是占位页（`dist/assets/` 已被忽略，产物由 CI 构建），所以本地 `npm run build` 会改动这个文件，提交前忽略它即可。

生成示例素材：`cd server && go run ./tools/seed ../media`。

## 目录结构

```
server/
  cmd/server/           入口：配置、依赖装配、优雅退出
  internal/api/         chi 路由与处理器（feed / media / admin / auth）
  internal/indexer/     扫描器（唯一写者，批量事务 + 进度节流）
  internal/store/       SQLite 双连接池、schema、权限规则、会话、收藏
  internal/thumbs/      缩略图 worker 队列
  internal/web/         前端产物 embed
  tools/seed/           示例素材生成器（不进镜像）
web/                    React + Vite + TypeScript 前端
```

## 权限模型

`path_rule` 每行对应一个相对路径：

- `visible = false`：该路径及其整棵子树强制不可见（即使子路径写了 `visible = true`）。
- `inherit = true`：子路径未单独配置时沿用该规则；`inherit = false` 时，子路径回到默认（可见、无密码）。
- `require_password = true`：访问该范围需要密码。解锁后 session 记录该路径，本次会话内其子树均可访问。

隐藏路径不会出现在 folder 列表、Feed、收藏列表里；有密码但未解锁的路径也不会返回媒体，只在文件夹栏显示锁图标。

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/feed?scope=&folder=&order=&seed=&cursor=&limit=&session_start=` | 浏览列表（权限过滤 + 范围 + 排序） |
| GET | `/api/folders` | 可访问的文件夹树（含封面、锁定标记） |
| GET | `/api/index-status` | 索引进度（state / total / scanned / media / preload） |
| GET | `/api/media/:id` | 原图 / 视频，支持 Range |
| GET | `/api/thumb/:id` | 缩略图（未就绪返回 404 并排队生成） |
| GET | `/api/me` | 当前会话（admin / 已解锁路径） |
| POST | `/api/unlock` | 路径密码校验，签发 session |
| GET | `/api/favorites` | 收藏列表 |
| POST / DELETE | `/api/favorite/:id` | 收藏 / 取消收藏 |
| POST | `/api/admin/login` \| `/api/admin/logout` | 管理登录 / 退出 |
| GET / PUT / DELETE | `/api/admin/rules` | 路径规则读取 / 更新 / 删除 |
| POST | `/api/admin/rescan` | 触发重扫（忙时 409） |
| GET | `/api/admin/status` \| `/api/admin/folders` | 索引统计 / 带规则的目录树 |

所有时间字段为 Unix 秒。

## 第一版不包含

Focus 态下直接翻页（锁定）、双击缩放、多用户、HEIC、多收藏夹分组；无 ffmpeg 时视频用占位缩略图。

## 已知取舍

- 随机排序无法走索引，`scope` 内全扫后排序；个人图库规模（数千～数万）实测可用，后续可预生成 `seed_rank` 临时表优化。
- 移动端手势（三态互斥、`touch-action` 分层）建议在真机 iOS Safari / Android Chrome 上再确认一次帧率。
