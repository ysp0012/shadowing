# 影子跟读 Shadowing

自托管的英语影子跟读网站，部署在 NAS 的 Docker 里，iPad、手机、电脑浏览器都能用。

## 功能

### 视频库

- 扫描挂载到 `/media` 下的视频库，按文件夹浏览，自动生成缩略图
- 字幕自动配对：同名字幕、带语言后缀的字幕（`.en.srt`、`.chs&eng.srt`…）、`subs/` 子文件夹、mkv 内嵌字幕
- mp4（H.264+AAC）直接播放；mkv、HEVC、AC3/DTS 音轨首次播放时无损转封装为 mp4 并缓存（Safari 可播）
- 字幕支持 srt / vtt / ass / 内嵌文本字幕，自动识别 UTF-8 / GBK / UTF-16 编码
- 双语字幕自动拆分为英文和中文；中英分开的两个文件会按时间合并

### 播放页与跟读模式

- 播放页按参考截图布局：左边视频和双语字幕，右边逐句列表；手机和 iPad 竖屏上下排列
- 五种模式：连续播放、逐句播放（每句播完暂停）、单句循环（2/3/5/10 次或无限）、AB 循环、影子跟读（每句播完停顿"句长 × 倍数"再播下一句，可设每句遍数）
- 倍速 0.5–1.5、字幕显示（双语 / 仅英文 / 仅中文 / 隐藏）、遮挡字幕（点一下再显示）、句首句尾余量
- 字幕时间偏移（按视频记住）、播放进度记忆、字幕文件选择与合并
- 打开本地文件：在浏览器里直接播放设备上的视频和字幕，不上传
- 快捷键：空格 播放/暂停 · ←→ 上一句/下一句 · ↑↓ 倍速 · Enter 重播 · R 单句循环 · S 跟读 · A AB 循环 · H 字幕显示

### 查词、收藏与家人账号

- 点字幕里的单词（视频下方，以及右侧列表中正在播放的那句）弹出查词卡片：音标、释义、考试标签、美音/英音朗读；变形词同时显示原形（played → play）
- 离线词典来自 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT），Docker 构建时自动生成，约 40 万词条、31 MB，不依赖外网
- 生词本：卡片上点 ☆ 加入，记录出处句子，可点回视频对应位置；可导出 CSV（方便导入 Anki）
- 收藏句子和笔记：字幕前的 ☆ 收藏、✎ 写笔记；右侧列表标出已收藏的句子
- 家人账号：首次打开创建管理员；管理员在"我的 → 账号"添加成员（密码可不设），可限制每人能看的视频库
- 播放进度和字幕偏移跟账号走，换设备接着学；首页显示"继续学习"

## 在飞牛 fnOS 上部署

镜像由 GitHub Actions 在每次推送到 `main` 时自动打包，同时支持 x86（amd64）和 ARM（arm64）：`ghcr.io/ysp0012/shadowing:latest`。

### 1. 让 NAS 能拉取镜像

仓库是私有的，镜像默认也是私有的，二选一：

- **推荐：在 NAS 上登录 GHCR。** 在 GitHub 打开 Settings → Developer settings → Personal access tokens → Tokens (classic)，新建一个只勾选 `read:packages` 的令牌。然后在飞牛的 SSH 终端执行：
  ```bash
  sudo docker login ghcr.io -u ysp0012
  # 密码处粘贴刚才的令牌
  ```
- 或者在 GitHub 的 Packages → shadowing → Package settings 里把镜像改为 Public（任何人都能下载这个镜像）。

国内网络拉取 ghcr.io 较慢时，可以在飞牛 Docker 设置里配置镜像加速，或换个时间重试。

### 2. 准备文件夹

- 找到视频所在的共享文件夹路径。飞牛的存储空间路径通常形如 `/vol1/1000/视频`，可在文件管理器里右键文件夹 →「详细信息」查看完整路径
- 新建一个放网站数据的文件夹，例如 `/vol1/1000/docker/shadowing`

### 3. 创建 Compose 项目

1. 飞牛 Docker → Compose → 新增项目，项目路径选上一步的数据文件夹
2. 粘贴 [`docker-compose.yml`](docker-compose.yml)。默认把存储空间 `/vol1` 只读挂到容器的 `/nas/vol1`；有多个存储空间就多加几行
3. 想直接预设管理员，就去掉 `ADMIN_NAME` / `ADMIN_PASSWORD` 两行前面的 `#` 并填好
4. 启动。第一次会下载镜像（约 300 MB）

### 4. 开始使用

- 浏览器打开 `http://NAS的IP:8686`。没有预设管理员时，第一次打开会让你创建管理员账号
- 管理员在「我的 → 视频库管理」里浏览 NAS 文件夹，选中放视频的文件夹并起个名字，就成了一个视频库；随时可以添加或移除，不会改动 NAS 上的文件
- 在「我的 → 账号」里给家人添加成员；可限制每人能看的视频库
- 新放进 NAS 的视频会每 30 分钟自动扫描一次，也可以在首页点「刷新视频库」
- iPad / iPhone：Safari 打开后点分享 →「添加到主屏幕」，之后像 App 一样全屏打开

### 更新

推送到 `main` 后等 Actions 打包完成（约 10 分钟），在飞牛 Compose 项目里点「拉取并重建」即可。数据保存在 `./data`，不会丢失。

### 在外面访问

- **Tailscale（推荐）**：飞牛和家人的设备都装 Tailscale，用 NAS 的 Tailscale 地址访问，不用暴露公网端口
- **反向代理 + 域名**：用飞牛自带的远程访问或反向代理，配好 HTTPS 后用域名访问；请给每个成员设置密码

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `NAS_DIR` | `/nas` | NAS 只读挂载点，管理员在网页里从这里选视频库 |
| `MEDIA_DIR` | `/media` | 兼容旧方式：这里的每个子文件夹自动成为一个视频库 |
| `ADMIN_NAME` / `ADMIN_PASSWORD` | 无 | 第一次启动时创建管理员（可选） |
| `DATA_DIR` | `/data` | 数据库和缓存 |
| `CACHE_LIMIT_GB` | `50` | 转封装缓存上限，超出后删最久没播的 |
| `SCAN_INTERVAL_MIN` | `30` | 自动扫描间隔，0 为关闭 |

## 开发

```bash
npm install
MEDIA_DIR=/path/to/videos DATA_DIR=./data npm run dev:server   # 后端 :8080
npm run dev:web                                                 # 前端 :5173，代理 /api
npm test
```

需要本机安装 ffmpeg / ffprobe。本地开发生成词典：`npm run dict -w server`（输出到 `data/ecdict.db`，用 `DATA_DIR=./data` 启动即可找到）。
