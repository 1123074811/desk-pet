# 桌宠音乐播放器 DeskPet

> 一个常驻 Windows 桌面的 Live2D 桌宠应用：精致的虚拟形象停在桌面一角，能播放本地与在线音乐、随节拍律动并对口型跟唱、滚动显示歌词，还支持拖拽抚摸互动、托盘快捷操作、全局快捷键，以及接入 OpenAI 兼容接口的 AI 文字聊天。

基于 **Electron + TypeScript + Vite + PixiJS + Live2D** 构建。

---

## ✨ 功能特性

### 桌宠形象与互动
- **透明置顶常驻**：无边框透明窗口，永远显示在桌面最上层，不占用任务栏。
- **鼠标智能穿透**：默认整窗鼠标穿透，仅当指针落在宠物身体/播放面板/聊天框上时才接收点击 —— 既能点到宠物，又不挡住桌面其它操作（桌宠类应用最关键的技术点）。
- **拖拽移动**：按住宠物拖动到任意位置，关闭后位置自动记忆，多显示器下越界会自动回到主屏。
- **点击 / 抚摸反应**：单击宠物随机播放动作或表情；在头部区域持续滑动鼠标即触发"被摸了很开心"的表情（带冷却时间）。
- **视线跟随**：宠物眼睛实时跟随鼠标位置。
- **空闲待机**：长时间无操作时随机切换表情，保持生动。

### 音乐播放
- **本地音乐**：导入整个文件夹（递归扫描子目录），支持 `mp3 / flac / wav / ogg / m4a / aac`，自动读取标题、歌手、封面等元数据。
- **在线音乐**：内置网易云搜索，关键词搜索后点击即可播放并自动加入播放列表（在线地址有时效，每次播放实时解析，遇 VIP/下架曲目自动跳过）。
- **完整播放控制**：播放/暂停、上一首/下一首、音量、进度条拖动、顺序连播、播放列表管理（导入/清空/点击切歌）。
- **状态持久化**：播放列表、当前曲目、音量、窗口位置在重启后保留。

### 音乐联动
- **节拍律动**：通过 Web Audio `AnalyserNode` 实时分析频谱，检测低频能量峰值作为节拍，驱动 Live2D 身体摆动参数（`ParamAngleX/Z`、`ParamBodyAngleX`）。
- **口型同步**：用低频能量模拟跟唱，驱动嘴部参数（`ParamMouthOpenY`）。
- **歌词滚动**：本地曲目自动加载同名 `.lrc` 文件（兼容 UTF-8 / GBK 编码），在线曲目获取网易云歌词，逐行同步显示。

### 系统集成
- **托盘菜单**：显示/隐藏宠物、播放/暂停、上下首、打开播放面板、开机自启开关、退出。
- **全局快捷键**：
  | 快捷键 | 功能 |
  |--------|------|
  | `Ctrl+Alt+P` / `MediaPlayPause` | 播放 / 暂停 |
  | `Ctrl+Alt+←` / `MediaPreviousTrack` | 上一首 |
  | `Ctrl+Alt+→` / `MediaNextTrack` | 下一首 |
  | `Ctrl+Alt+H` | 显示 / 隐藏宠物 |
- **单实例运行**：重复启动会聚焦到已有窗口。

### AI 文字聊天
- **OpenAI 兼容接口**：填入 Base URL + API Key + 模型名即可接入 DeepSeek、通义千问、OpenAI 等（默认预填 DeepSeek 兼容格式）。
- **流式逐字回复**：聊天气泡中逐字显示。
- **自定义人设**：可在设置中编辑桌宠的性格 system prompt（默认是活泼粘人的"小桌"）。
- **Key 安全**：API Key 通过 `safeStorage` 加密存储于本地，渲染进程不直接持有，所有请求经主进程代理转发。

### 自定义 Live2D 模型
- 支持导入用户自己的 Cubism 3/4 模型（选择 `.model3.json`），带格式校验，可一键恢复内置默认模型。
- 通过自定义 `model://` 协议从任意目录加载模型及其贴图、动作等相对资源。
- 动作组通用适配：自动识别 Tap/Touch 类动作组用于点击反馈。

---

## 🎮 操作速查

| 操作 | 效果 |
|------|------|
| 左键拖动宠物 | 移动位置 |
| 单击宠物 | 随机动作 / 表情 |
| 头部滑动鼠标 | 抚摸反应 |
| 右键宠物 | 打开 / 收起播放面板 |
| 双击宠物 | 打开 / 收起聊天框 |

> 播放面板与聊天框互斥，打开其一会自动收起另一个，避免重叠遮挡。

---

## 🛠️ 技术栈

| 层 | 选择 |
|----|------|
| 应用框架 | Electron 33 + TypeScript + electron-vite |
| Live2D 渲染 | PixiJS 6 + pixi-live2d-display + Live2D Cubism Core |
| 音频播放与分析 | Web Audio API（HTMLAudioElement + AnalyserNode） |
| 音乐元数据 | music-metadata |
| 歌词 | 自写 `.lrc` 解析器（含 GBK 兼容） |
| 数据持久化 | electron-store |
| AI 聊天 | fetch 调用 OpenAI 兼容 `/chat/completions`（流式） |
| 在线音乐 | NeteaseCloudMusicApi（主进程内直接调用） |
| 打包 | electron-builder（NSIS 安装包） |

---

## 📂 项目结构

```
desk-pet/
├─ src/
│  ├─ main/
│  │  └─ index.ts          # 主进程：窗口/托盘/快捷键/自启/IPC/AI 代理/在线音乐/模型管理
│  ├─ preload/
│  │  └─ index.ts          # contextBridge 暴露的 IPC 白名单 API
│  └─ renderer/
│     ├─ index.html        # 页面骨架（宠物画布 + 播放面板 + 聊天框）
│     ├─ public/
│     │  ├─ models/haru/   # 内置 Live2D 示例模型
│     │  └─ vendor/        # Live2D Cubism Core 运行时
│     └─ src/
│        ├─ main.ts        # 渲染进程入口：鼠标穿透管理、各模块装配
│        ├─ pet.ts         # Live2D 渲染、互动、音乐联动参数驱动
│        ├─ player.ts      # 播放器：本地/在线播放、频谱分析、节拍、歌词
│        ├─ chat.ts        # AI 聊天气泡
│        ├─ settings.ts    # 设置面板
│        └─ style.css
├─ scripts/                # 托盘/应用图标生成脚本
├─ resources/tray.png      # 托盘图标
├─ build/icon.png          # 应用图标
├─ electron.vite.config.ts
└─ package.json
```

---

## 🏗️ 系统架构

```
┌─────────────────────────────────────────────┐
│ Electron 主进程 (main)                        │
│  - 透明置顶宠物窗口管理 / 鼠标穿透切换           │
│  - 托盘、全局快捷键、开机自启、单实例锁          │
│  - 文件对话框（导入音乐文件夹 / Live2D 模型）    │
│  - electron-store 持久化                       │
│  - AI 聊天代理（Key 不出主进程，流式转发）       │
│  - 在线音乐（NeteaseCloudMusicApi 搜索/取流/歌词）│
│  - media:// 与 model:// 自定义协议             │
└──────────────┬──────────────────────────────┘
               │ IPC (contextBridge 严格白名单)
┌──────────────┴──────────────────────────────┐
│ 渲染进程 (renderer)                           │
│   PixiJS + Live2D 宠物  |  播放器面板  |  聊天框 │
│   音频引擎(单例) + 节拍/能量分析               │
└─────────────────────────────────────────────┘
```

**音乐 → Live2D 联动管线：**
```
AudioElement → AnalyserNode → 每帧取频谱/能量
  → 节拍检测(低频能量峰值) → 身体摆动参数(ParamAngleX/Z, ParamBodyAngleX)
  → 低频能量 → 口型参数(ParamMouthOpenY) 模拟跟唱
```

> 远程音频经 `media://remote/` 协议代理转发并补充 CORS 头，绕过跨域限制，确保 Web Audio 频谱分析对在线音乐同样可用。

---

## 🚀 开发与运行

### 环境要求
- Node.js 18+
- Windows 10 / 11

### 安装依赖
```bash
npm install
```

### 开发调试
```bash
npm run dev
```

### 构建
```bash
npm run build      # 编译到 out/
npm run start      # 预览构建产物
```

### 打包 Windows 安装包
```bash
npm run dist       # 生成 NSIS 安装包到 release/
```

### 生成图标（可选）
```bash
npm run gen:icon
```

---

## ⚙️ 配置说明

### AI 聊天
双击宠物呼出聊天框，在设置中填写：
- **Base URL**：如 `https://api.deepseek.com/v1`（默认）
- **API Key**：你的密钥（加密存储于本地）
- **模型名**：如 `deepseek-chat`（默认）
- **人设**：自定义桌宠性格的 system prompt

### 歌词
本地音乐的歌词需放置与音频文件**同名同目录**的 `.lrc` 文件（如 `稻香.mp3` → `稻香.lrc`）。在线音乐自动获取歌词。

### 自定义模型
在设置中选择你的 Live2D 模型的 `.model3.json` 文件即可切换，支持一键恢复默认模型。

---

## 📝 许可与说明

- **Live2D Cubism Core / 示例模型**：内置示例模型仅供开发与个人自用，需遵守 [Live2D 出版许可协议](https://www.live2d.com/)，请勿二次分发；用户导入的第三方模型由使用者自行负责其版权。
- **在线音乐**：基于开源 NeteaseCloudMusicApi，仅供个人学习研究使用，接口失效时不影响本地播放。
- 本项目为个人学习项目。
```