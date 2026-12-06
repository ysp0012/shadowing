# 影子跟读 Shadowing

自托管的英语影子跟读网站，部署在 NAS 的 Docker 里，iPad、手机、电脑浏览器都能用。

## 当前进度（第一步：骨架和视频库）

- 扫描挂载到 `/media` 下的视频库，按文件夹浏览，自动生成缩略图
- 字幕自动配对：同名字幕、带语言后缀的字幕（`.en.srt`、`.chs&eng.srt`…）、`subs/` 子文件夹、mkv 内嵌字幕
- mp4（H.264+AAC）直接播放；mkv、HEVC、AC3/DTS 音轨首次播放时无损转封装为 mp4 并缓存（Safari 可播）
- 字幕支持 srt / vtt / ass / 内嵌文本字幕，自动识别 UTF-8 / GBK / UTF-16 编码
- 双语字幕自动拆分为英文和中文；中英分开的两个文件会按时间合并
- 基础播放页：当前句高亮、点句跳转、上一句/下一句、倍速、空格和方向键快捷键

## 在飞牛 fnOS 上部署

1. 打开 Docker → Compose → 新建项目，粘贴 [`docker-compose.yml`](docker-compose.yml)
2. 把 `volumes` 里冒号左边改成你视频文件夹的真实路径，每一行是一个视频库
3. 启动后浏览器打开 `http://NAS的IP:8686`

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `MEDIA_DIR` | `/media` | 每个子文件夹是一个视频库 |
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

需要本机安装 ffmpeg / ffprobe。
