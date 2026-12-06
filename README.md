# dsh-plugin-notify

DeepSeek Harness（DSH）轻量级系统通知插件。在智能体**任务完成**、**等待审批**、**需要回答**或**会话异常结束**时弹出高清晰度系统通知，并播放按状态区分音色的 Web Audio 提示音；点击通知自动激活 DeepSeek Harness 窗口并跳转回对应会话。

## 核心特性

- **四态事件提醒与分态提示音**
  - **任务完成（Completed）**：自动清洗 Markdown、代码块与长文本，提取自然语言核心结论作为通知摘要。
  - **等待审批（Approval）**：以高优先级监听审批请求，展示工具名与审批原因，处理完毕后自动消除通知。
  - **需要回答（Question）**：完整兼容 `ask_user_question` 前台倒计时与 `ASK_TIMED_OUT` 挂起态，切走会话后仍可靠提醒，直到回复或关闭。
  - **异常结束（Error）**：覆盖模型请求异常（`error`）、达到长度上限截断（`max-tokens`）、策略拦截（`blocked`）、钩子中止及 `agent/error` 兜底。
- **Windows 原生全屏置顶通知**
  - 基于单进程懒启动（空闲 60 秒自动退出）的 32 位逐像素 Alpha 分层窗口 + ClearType 次像素文本渲染，支持全屏视频/游戏上层显示、抗锯齿圆角、1px 像素对齐发丝边框、DeepSeek Harness 应用图标识别与多通知堆叠汇总。
  - 非 Windows 平台或原生宿主不可用时，自动无缝降级为浏览器 Web Notification。
- **精确前台免打扰**
  - 实时感知窗口焦点、页面可见性、当前打开会话、侧边栏全局面板与设置弹窗状态。
  - 仅当用户正停留在目标会话窗口时静默；即使 DSH 在前台，只要用户处于侧边栏标签页或设置弹窗中仍会正常提醒。
- **子代理静默与多端音效防重**
  - 默认过滤后台子代理会话状态，避免干扰主流程；同时打开多个 DSH 窗口/标签页时仅由主活跃端播放一次提示音。
- **与 DSH 风格一致的设置页**
  - 在「设置 > 通知」中提供开关、音量调节（0%–100%）、四态通知测试与一键清除所有通知。

## 安装方式

### 1. 克隆仓库

```bash
git clone https://github.com/dawn2766/dsh-plugin-notify.git
```

### 2. 安装到 DeepSeek Harness

在 DeepSeek Harness 中让智能体调用内置插件管理器安装本地目录，或在插件配置中引入本包路径（`package.json` 已声明 `dsh.bundle.patch` 与 `dsh.client`）。

安装完成后重启 DeepSeek Harness 或刷新页面，即可在 **设置 > 通知** 中看到配置界面。

## 配置项说明

所有配置自动持久化到当前 DSH Profile：

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | 通知总开关 |
| `muteForegroundSession` | `boolean` | `true` | DSH 在前台且正处于目标会话窗口时不提醒（位于侧边栏标签页或设置弹窗时仍提醒） |
| `muteSubagent` | `boolean` | `true` | 过滤后台子代理会话通知，仅提醒主会话 |
| `persistent` | `boolean` | `true` | 通知常驻，仅在点击跳转或手动关闭后消失；关闭后 6 秒自动消失（鼠标悬停暂停计时） |
| `volume` | `number` | `60` | 提示音音量（`0`–`100`，`0` 为静音） |

## 目录结构

```text
dsh-plugin-notify/
├── index.js                 # Host 端入口：事件监听、配置持久化、SSE/HTTP 路由
├── client.js                # Client 端入口：设置页 UI、前台状态上报、Web Audio 提示音
├── lib/
│   ├── config.js            # 配置归一化、子代理识别与前台免打扰判定
│   ├── summary.js           # 长响应 Markdown 清洗、智能摘要与异常结束格式化
│   ├── win-overlay.js       # Windows 原生通知子进程管理器（NDJSON 通信与降级）
│   └── win-toast-host.ps1   # Windows 分层窗口通知宿主（ClearType 渲染、堆叠、窗口激活）
├── locale/
│   ├── zh.json              # 中文插件元信息
│   └── en.json              # 英文插件元信息
├── test/
│   └── notify.test.mjs      # 单元测试
├── cordis.patch.yml         # DSH Bundle 注册补丁
├── icon.svg                 # 插件图标
└── package.json             # 插件清单
```

## 开发与测试

```bash
# 语法检查
node --check index.js client.js lib/config.js lib/summary.js lib/win-overlay.js

# 运行单元测试
node test/notify.test.mjs
```

## 许可证

MIT
