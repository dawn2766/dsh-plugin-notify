<div align="center">
  <img src="icon.svg" width="72" height="72" alt="dsh-plugin-notify icon" />
  <h1>dsh-plugin-notify</h1>
  <p><strong>DeepSeek Harness（DSH）轻量级系统通知与提示音插件</strong></p>
  <p>四态事件提醒 · Windows / macOS 原生通知 · ds-harness-remote 远程会话本地提醒 · Web Audio 分态提示音 · 零外部依赖</p>
  <p><strong>简体中文</strong> &nbsp;|&nbsp; <a href="README.en.md">English</a></p>
</div>

---

## 界面预览

### Windows 原生置顶弹窗（深色 / 浅色双主题）

基于 32 位逐像素 Alpha 分层窗口与 ClearType 文本渲染，支持置顶显示（兼容全屏视频/游戏场景）、状态徽章区分、多通知自动堆叠与顶部汇总清除栏；点击任意通知即可唤醒 DeepSeek Harness 并跳转至对应会话。

| 深色主题（Dark） | 浅色主题（Light） |
| :---: | :---: |
| ![深色主题四态原生通知弹窗](docs/screenshots/toast-dark.png) | ![浅色主题四态原生通知弹窗](docs/screenshots/toast-light.png) |

### 设置页（设置 > 通知）

与 DeepSeek Harness 原生主题令牌深度融合，提供通知行为开关、提示音音量滑块、四态实时试听测试与一键清除所有通知。

<div align="center">
  <img src="docs/screenshots/settings-notify.png" width="680" alt="DeepSeek Harness 设置 > 通知 界面" />
</div>

---

## 核心特性

### 1. 四态事件提醒与分态提示音

内置 Web Audio API 合成的柔和提示音，无需额外音频文件，通过不同音程即可听声辨态：

| 状态 | 徽章 | 触发场景 | 提示音特征 | 自动消除 |
| --- | --- | --- | --- | --- |
| **任务完成** | 绿色 · 任务完成 | 智能体完成回复，自动清洗 Markdown、代码块与长文本，提取核心结论摘要 | 柔和三音上行和弦（C5 → E5 → G5） | 点击跳转、手动关闭或切回对应会话 |
| **等待审批** | 琥珀 · 等待审批 | 高优先级监听工具审批请求，展示工具名与审批原因 | 双组上行提示音（A4 → D5） | 审批通过或拒绝后自动消除 |
| **需要回答** | 蓝色 · 需要回答 | 完整兼容 `ask_user_question` 前台倒计时与 `ASK_TIMED_OUT` 挂起态 | 轻快双音上滑（E5 → B5/C6） | 回复问题、点击跳转或手动关闭 |
| **异常结束** | 红色 · 异常结束 | 覆盖模型异常（`error`）、长度截断（`max-tokens`）、策略拦截（`blocked`）、钩子中止与 `agent/error` | 柔和下行提醒音（C5 → G4） | 点击跳转、手动关闭或重新发起对话 |

### 2. Windows / macOS 原生通知与跨平台兜底

- **Windows 原生置顶弹窗**：单进程懒启动（空闲 60 秒自动退出），32 位逐像素 Alpha 分层窗口 + ClearType 次像素渲染、1px 发丝边框、自动识别应用图标，同屏最多堆叠 4 条并带顶部汇总清除栏。
- **macOS 原生系统通知**：零外部依赖；检测到 `terminal-notifier` 时优先使用（支持按会话分组替换、清除与点击回调），未安装时自动使用系统内置 `osascript` 发送通知；原生通道均静音发送，由 Web Audio 统一播放提示音避免重复响铃。
- **跨平台自动降级**：Linux、无 GUI 环境或原生通道不可用时，无缝降级为浏览器 Web Notification。

### 3. ds-harness-remote 远程会话本地提醒

- **零远程侵入**：仅需在本机安装 `dsh-plugin-notify`，通过 `ds-harness-remote` 连接远程主机（或远程虚拟后端）时，**无需远程主机安装本插件**即可在本机弹出远程会话的完成、审批、提问与异常通知。
- **完整复用本地能力**：自动继承本机原生通知（Windows/macOS）、分态提示音、前台会话免打扰、子代理过滤、多标签页去重与点击聚焦远程会话。

### 4. 精确前台免打扰与多端防重

- **窗口与视图感知**：实时同步窗口焦点、页面可见性、当前会话、侧边栏面板与设置弹窗状态。仅当用户正停留在目标会话窗口时静默；即使 DSH 在前台，只要位于侧边栏标签页或设置弹窗中仍会正常提醒。
- **子代理静默**：默认过滤后台子代理（Subagent）会话状态，避免干扰主流程。
- **多端音效防重**：同时打开多个 DSH 窗口或浏览器标签页时，仅由主活跃端播放一次提示音。

---

## 安装方式

### 方式一：通过 npm 安装（推荐）

在 DeepSeek Harness 中打开 **插件 > 添加插件**，或直接让智能体调用 `plugin_manager` 安装：

```text
@dawn2766/dsh-plugin-notify
```

### 方式二：通过 GitHub 仓库安装

```text
github:dawn2766/dsh-plugin-notify
```

### 方式三：本地克隆安装（开发调试）

```bash
git clone https://github.com/dawn2766/dsh-plugin-notify.git
```

随后在 DeepSeek Harness 中通过 **插件 > 添加插件** 选择本地克隆目录，或让智能体调用 `plugin_manager` 安装该绝对路径。

> 安装完成后刷新页面或重启 DeepSeek Harness，即可在 **设置 > 通知** 中查看并配置插件。

---

## 配置项说明

所有配置均自动持久化至当前 DSH Profile：

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | 通知总开关 |
| `muteForegroundSession` | `boolean` | `true` | DSH 在前台且正处于目标会话窗口时不提醒（位于侧边栏标签页或设置弹窗时仍提醒） |
| `muteSubagent` | `boolean` | `true` | 过滤后台子代理会话通知，仅提醒主会话 |
| `muteUngrouped` | `boolean` | `false` | 忽略未归属任何工作区（未分组）的会话提醒，仅提醒已分组会话 |
| `persistent` | `boolean` | `true` | 通知常驻，仅在点击跳转、进入对应会话或手动关闭后消失；关闭后 6 秒自动消失（鼠标悬停暂停计时） |
| `volume` | `number` | `60` | 提示音音量（`0`–`100`，`0` 为静音） |

---

## 目录结构

```text
dsh-plugin-notify/
├── index.js                      # Host 端入口：事件监听、配置持久化、SSE/HTTP 路由
├── client.js                     # Client 端入口：设置页 UI、前台状态上报、Web Audio 提示音
├── lib/
│   ├── config.js                 # 配置归一化、子代理识别与前台免打扰判定
│   ├── summary.js                # 长响应 Markdown 清洗、智能摘要与异常结束格式化
│   ├── win-overlay.js            # Windows 原生通知子进程管理器（NDJSON 通信与降级）
│   ├── win-toast-host.ps1        # Windows 分层窗口通知宿主（ClearType 渲染、堆叠、窗口激活）
│   └── macos-overlay.js          # macOS 原生通知适配器（terminal-notifier / osascript 与降级）
├── locale/
│   ├── zh.json                   # 中文插件元信息
│   └── en.json                   # 英文插件元信息
├── docs/
│   ├── DETAIL.zh.md              # DSH 插件详情页（中文）
│   ├── DETAIL.md                 # DSH 插件详情页（English）
│   └── screenshots/              # 设置页与原生弹窗实拍截图
├── test/
│   └── notify.test.mjs           # 单元测试
├── cordis.patch.yml              # DSH Bundle 注册补丁
├── icon.svg                      # 插件图标
├── package.json                  # 插件清单与 npm 发布配置
├── README.md                     # 中文文档
└── README.en.md                  # English documentation
```

---

## 开发与测试

```bash
# 语法检查
npm run check

# 运行单元测试
npm test
```

## 许可证

MIT © dawn2766
