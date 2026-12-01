# Image Feed

单用户的图片 / 视频流浏览应用：移动端上下滑动（TikTok 式），点按浮起为玻璃卡片可双指缩放；桌面端带可收起的缩略图栏。后端 Go + SQLite，前端 React + Vite，最终打包为单个 Docker 镜像。

[GitHub](https://github.com/AndreasByrsting/lmageFeed) · [Docker Hub](https://hub.docker.com/repository/docker/andreasgyh/imagefeed)

## 功能

- **异步索引**：启动后后台扫描 `/media`，扫描期间前台即可浏览已扫完的内容（`GET /api/feed` 只返回 `indexed_at IS NOT NULL AND deleted = 0`）。增量比对 `mtime + size`，磁盘上消失的记录标记 `deleted = 1`，并同步删除对应的缩略图缓存。
- **三态浏览**：Feed（翻页）→ Focus（浮起玻璃卡片）→ Zoom（`scale > 1`）。双指缩放作用于**整张卡片**（边框、圆角、投影一起放大），Focus 态锁定翻页，退出时销毁覆盖层，手势上下文彻底隔离。
- **排序与范围**：默认**全局随机**，每次打开、每次刷新都是不同的开场；也可切到「顺序」（按文件名）。选择记在 localStorage，下次进入沿用。随机排序用整数 LCG 散列 `((id * 1103515245 + seed) & 0x7FFFFFFF)`，分页不重复；`indexed_at < session_start` 保证索引期间新增内容不插队。
- **失效素材清理**：扫描后自动从影像流移除，缩略图一并清掉；即使索引还没更新，打开时若原图返回 404 也会立刻从列表里摘掉，不会停在空白卡片上。
- **路径权限**：`path_rule` 树，支持可见性、路径密码、继承；命中密码路径时 `POST /api/unlock` 校验后写 SQLite session（HttpOnly Cookie）。
- **全站访问密码**：后台可随时开启、修改、关闭。开启后访客打开站点先看到验证页，通过后写入会话；改密会立刻吊销所有已通过的会话，管理员会话不受影响，忘记密码仍可用 `ADMIN_PASSWORD` 登录后台重置。
- **定时扫描**：后台用 cron 表达式配置自动重扫，默认每天 01:00 跑一次。策略存在数据库里，改完立即生效、无需重启容器；填错表达式会就地报错且不覆盖原有配置。
- **收藏**：全局单用户收藏。浏览范围面板顶部固定「我的收藏」，直接列出收藏内容（不再按子路径分组）；在里面取消收藏，卡片立即消失。
- **管理后台**：默认密码警告、索引进度、重新扫描、定时扫描（cron）、路径规则编辑（可见 / 密码 / 继承）、全站访问密码；路径树可逐级折叠，深层目录不再一次性铺满屏幕。
- **日间 / 夜间配色**：默认跟随浏览器时间（06:00–18:00 日间，其余夜间），点击右上角按钮可循环切换「自动 → 日间 → 夜间 → 自动」，选择存在 localStorage。
- **缩略图**：`/data/thumbs` 缓存，480px JPEG，低优先级 worker 生成；缩略图未就绪时前端自动重试或回退原图。安装 ffmpeg 后可为视频生成真实首帧。

## 快速开始

镜像已发布在 Docker Hub（`linux/amd64` / `linux/arm64`），一条命令拉起：

```bash
docker run -d --name imagefeed \
  -p 8080:8080 \
  -v /host/photos:/media:ro \
  -v /host/data:/data \
  -e ADMIN_PASSWORD='换成你的密码' \
  andreasgyh/imagefeed:latest
```

- `/host/photos` 换成你自己的图片目录，以只读方式挂到容器里的 `/media`
- `/host/data` 存放数据库、会话和缩略图缓存，需要可写
- `ADMIN_PASSWORD` 是后台管理密码，不设置时默认 `123456`（启动日志会一直提醒你改）

打开 `http://localhost:8080` 即可。首次启动会在后台建立索引，扫描期间已扫完的图片就能正常刷。

也可以先改 `docker-compose.yml` 里的媒体路径和密码，再：

```bash
docker compose up -d
```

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

> `server/internal/web/dist/` 里提交的 `index.html` 只是占位页（`dist/assets/` 不入库，构建镜像时会重新生成），本地执行 `npm run build` 会改动这个文件，提交前跳过它即可。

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

## 全站访问密码

进入后台（右上角齿轮 → `ADMIN_PASSWORD`）后，在「访问密码」卡片里设置一个不少于 4 位的密码并保存，站点立即关闭对外访问：

- 访客打开首页只看到验证页，通过后写入 HttpOnly 会话 Cookie，之后所有 `/api`（含原图、缩略图）才可访问。
- 修改密码**不需要输入旧密码**，保存后所有已通过的访客会话立即失效，需要重新验证。
- 后台内的「关闭保护」会删除密码，站点恢复公开访问。
- 管理员会话（`ADMIN_PASSWORD` 登录）始终放行，所以即使忘了访问密码也能进后台重置。

实现上没有引入 JWT：访问状态记在服务端 `session` 表的 `gate` 字段里（与路径解锁共用同一套会话），改密时一条 `UPDATE` 就能吊销全部通行证；JWT 是无状态的，改密后想立刻失效反而要再加一层黑名单或版本表。

静态前端资源（HTML / JS / CSS）不加锁 —— 它们只是空壳，不含任何影像；真正的内容接口（feed、folders、原图、缩略图）全部在锁后面。

## 定时扫描

后台「定时扫描」卡片里用一个标准五段 cron 表达式（`分 时 日 月 周`）配置自动重扫，默认 `0 1 * * *`，即每天 01:00 跑一次：

- 支持 `*`、`a`、`a-b`、`*/n`、`a-b/n` 与逗号列表，以及 `@daily` / `@hourly` / `@weekly` / `@monthly` / `@yearly` 这类别名；星期里 `0` 和 `7` 都代表周日。
- 改动即时生效：表达式与开关都写进 `setting` 表，保存后调度器立刻换成新规则，不需要重启容器。
- 表达式不合法时接口返回 400 并附带具体原因（哪个字段、超了哪个范围），原配置保持不变。
- 卡片内直接显示「下次执行」与「上次触发」时间；关掉开关后只剩手动扫描。
- 到点时如果已经有一轮扫描在跑，这一轮会被跳过并写日志，不会排队堆叠。

时间按容器时区计算，部署时可用 `-e TZ=Asia/Shanghai` 固定时区。

## 失效素材

文件从媒体目录消失后有三层处理，任何一层单独生效都不会留下坏图：

1. **扫描**把对应的行标记 `deleted = 1`，同时删除 `{id}_{mtime}.jpg` 缩略图；每轮扫描结束还会清扫不再对应任何存活行的缩略图（例如文件被原地替换后留下的旧 mtime 版本）。媒体目录整体为空时跳过清扫，避免挂载出错把缓存清空。
2. **前台**轮询 `/api/index-status` 的 `finishedAt`，一有新扫描完成就自动重新拉取列表 —— 不依赖能否刚好观察到 `scanning` 状态（小图库扫描只要十几毫秒，按状态跳变判断会漏掉）。已删除的素材直接消失，不需要手动刷新。
3. **兜底**：某张图加载时 `/api/media/:id` 返回 404，前端用一次 HEAD 探测确认文件确实不在，再把它从当前列表移除，不会停在空白卡片上。网络抖动不会被误判（HEAD 失败不删）。

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/feed?scope=&folder=&order=&seed=&cursor=&limit=&session_start=` | 浏览列表（权限过滤 + 范围 + 排序）；`scope=fav` 只看收藏 |
| GET | `/api/folders` | 可访问的文件夹树（含封面、锁定标记） |
| GET | `/api/index-status` | 索引进度（state / total / scanned / media / preload） |
| GET | `/api/media/:id` | 原图 / 视频，支持 Range 与 HEAD（HEAD 用于探测文件是否还在） |
| GET | `/api/thumb/:id` | 缩略图（未就绪返回 404 并排队生成） |
| GET | `/api/me` | 当前会话（admin / 已解锁路径） |
| GET / POST | `/api/gate` | 全站访问密码状态 / 验证 |
| POST | `/api/unlock` | 路径密码校验，签发 session |
| GET | `/api/favorites` | 收藏列表 |
| POST / DELETE | `/api/favorite/:id` | 收藏 / 取消收藏 |
| POST | `/api/admin/login` \| `/api/admin/logout` | 管理登录 / 退出 |
| GET / PUT / DELETE | `/api/admin/rules` | 路径规则读取 / 更新 / 删除 |
| GET / PUT / DELETE | `/api/admin/gate` | 全站访问密码读取 / 设置（含改密）/ 关闭 |
| GET / PUT | `/api/admin/schedule` | 定时扫描策略读取 / 设置（cron + 开关，非法表达式 400） |
| POST | `/api/admin/rescan` | 触发重扫（忙时 409） |
| GET | `/api/admin/status` \| `/api/admin/folders` | 索引统计 / 带规则的目录树 |

所有时间字段为 Unix 秒。

## 第一版不包含

Focus 态下直接翻页（锁定）、双击缩放、多用户、HEIC、多收藏夹分组；无 ffmpeg 时视频用占位缩略图。

## 已知取舍

- 随机排序无法走索引，`scope` 内全扫后排序；个人图库规模（数千～数万）实测可用，后续可预生成 `seed_rank` 临时表优化。
- 全站访问密码只保护数据接口；`/api/admin/login` 不锁（它是找回访问密码的入口），仍靠 `ADMIN_PASSWORD` 和失败延迟兜底，公网部署请用强密码。
- 移动端手势（三态互斥、`touch-action` 分层）建议在真机 iOS Safari / Android Chrome 上再确认一次帧率。
