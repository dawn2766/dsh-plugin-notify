window.__ModuleLoader__.load({
  id: '@dawn2766/dsh-plugin-notify',
  factory(require) {
    const React = require('react')
    const { createElement: h, useEffect, useRef, useState } = React

    const NS = 'dsh-notify'
    const API_BASE = '/api/dsh-notify'
    const EVENTS_PATH = '/dsh-notify/events'
    const DEFAULT_CONFIG = {
      enabled: true,
      muteForegroundSession: true,
      muteSubagent: true,
      muteUngrouped: false,
      persistent: true,
      volume: 60,
    }

    const LOCALES = {
      zh: {
        nav: '通知',
        'group.behavior': '通知行为',
        'group.sound': '提示音与测试',
        'enabled.title': '开启通知',
        'enabled.desc': '在任务完成、等待工具审批、需要回答问题或会话异常结束时发送提醒',
        'muteForeground.title': '前台会话不提醒',
        'muteForeground.desc': 'DSH 在前台且正处于当前会话窗口时不提醒；若切换至侧边栏标签页或设置页仍会提醒',
        'muteSubagent.title': '子代理不提醒',
        'muteSubagent.desc': '过滤后台子代理会话的状态通知，仅提醒主会话',
        'muteUngrouped.title': '未分组对话不提醒',
        'muteUngrouped.desc': '忽略未归属任何工作区（未分组）的会话提醒，仅提醒已分组会话',
        'persistent.title': '通知常驻',
        'persistent.desc': '开启后通知不会自动消失，仅在点击跳转、进入对应会话或手动关闭后消失',
        'volume.title': '提示音音量',
        'volume.desc': '按事件类型播放区分音色的柔和提示音，设为 0% 即静音',
        'test.title': '试听与通知测试',
        'test.desc': '弹出对应状态的真实通知并播放对应提示音',
        'test.completed': '任务完成',
        'test.approval': '等待审批',
        'test.question': '需要回答',
        'test.error': '异常结束',
        'test.dismissAll': '清除所有通知',
        'status.native': '当前使用 Windows 原生置顶通知',
        'status.native.darwin': '当前使用 macOS 原生系统通知',
        'status.web': '当前使用浏览器通知兜底',
        'status.remote': '已启用远程会话本地提醒',
        'error.load': '无法读取通知配置，请稍后重试',
        'error.save': '保存失败，请重试',
        'error.test': '发送测试通知失败，请重试',
        'error.dismiss': '清除通知失败，请重试',
        'fallback.completed': '任务已完成',
        'fallback.approval': '等待审批',
        'fallback.question': '需要你的回答',
        'fallback.error': '会话异常结束',
      },
      en: {
        nav: 'Notifications',
        'group.behavior': 'Behavior',
        'group.sound': 'Sound & test',
        'enabled.title': 'Enable notifications',
        'enabled.desc': 'Notify when a task completes, waits for approval, asks a question, or ends with an error',
        'muteForeground.title': 'Mute foreground session',
        'muteForeground.desc': 'Suppress alerts while DSH is focused on the active session; alerts still fire in sidebar panels or Settings',
        'muteSubagent.title': 'Mute subagents',
        'muteSubagent.desc': 'Filter out background subagent status alerts and notify for main sessions only',
        'muteUngrouped.title': 'Mute ungrouped sessions',
        'muteUngrouped.desc': 'Suppress alerts for sessions outside any workspace (Ungrouped) and notify for grouped sessions only',
        'persistent.title': 'Persistent notifications',
        'persistent.desc': 'Keep notifications visible until clicked, entering the session, or manually dismissed',
        'volume.title': 'Notification volume',
        'volume.desc': 'Play distinct chimes per event type; set to 0% to mute',
        'test.title': 'Preview & test',
        'test.desc': 'Trigger a live notification and play its chime',
        'test.completed': 'Completed',
        'test.approval': 'Approval',
        'test.question': 'Question',
        'test.error': 'Error',
        'test.dismissAll': 'Dismiss all',
        'status.native': 'Using native Windows always-on-top notifications',
        'status.native.darwin': 'Using native macOS system notifications',
        'status.web': 'Using browser Web Notifications fallback',
        'status.remote': 'Remote session forwarding active',
        'error.load': 'Could not load notification settings.',
        'error.save': 'Could not save settings. Please try again.',
        'error.test': 'Could not send test notification.',
        'error.dismiss': 'Could not dismiss notifications.',
        'fallback.completed': 'Task completed',
        'fallback.approval': 'Approval required',
        'fallback.question': 'Input needed',
        'fallback.error': 'Session ended with error',
      },
    }

    const STYLES = [
      '.dsh-notify-section{display:flex;flex-direction:column;width:100%}',
      '.dsh-notify-group{display:flex;flex-direction:column}',
      '.dsh-notify-group+.dsh-notify-group{margin-top:20px}',
      '.dsh-notify-group-title{margin:0;padding:4px 0 6px;font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-notify-card{display:flex;flex-direction:column}',
      '.dsh-notify-row{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:16px 0;border-bottom:0.5px solid var(--dsw-alias-border-l2)}',
      '.dsh-notify-group:last-of-type .dsh-notify-row:last-child{border-bottom:none}',
      '.dsh-notify-row-stack{flex-direction:column;align-items:stretch;gap:12px}',
      '.dsh-notify-row-disabled{opacity:0.45}',
      '.dsh-notify-row-text{flex:1;min-width:0;padding-right:12px}',
      '.dsh-notify-title{font-size:14px;font-weight:400;line-height:22px;color:var(--dsw-alias-label-primary)}',
      '.dsh-notify-desc{margin-top:4px;font-size:12px;font-weight:400;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-notify-switch{box-sizing:border-box;position:relative;flex:0 0 auto;width:36px;height:20px;padding:2px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3);cursor:pointer;transition:background-color .15s ease}',
      '.dsh-notify-switch[aria-checked="true"]{background:var(--dsw-alias-state-business-primary)}',
      '.dsh-notify-switch:disabled{cursor:default}',
      '.dsh-notify-switch:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}',
      '.dsh-notify-switch-thumb{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb);box-shadow:0 1px 2px rgba(0,0,0,0.28);transition:transform .15s ease,background-color .15s ease}',
      '.dsh-notify-switch[aria-checked="true"] .dsh-notify-switch-thumb{transform:translateX(16px);background:var(--dsw-alias-bg-base)}',
      '.dsh-notify-slider-wrap{display:inline-flex;align-items:center;gap:12px;flex-shrink:0}',
      '.dsh-notify-slider{-webkit-appearance:none;appearance:none;width:148px;height:4px;margin:0;border-radius:999px;outline:none;cursor:pointer}',
      '.dsh-notify-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-state-business-primary);border:2px solid var(--dsw-alias-bg-layer-2);box-shadow:0 1px 3px rgba(0,0,0,0.28);cursor:pointer;transition:transform .12s ease}',
      '.dsh-notify-slider:not(:disabled)::-webkit-slider-thumb:hover{transform:scale(1.12)}',
      '.dsh-notify-slider:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:4px}',
      '.dsh-notify-slider:disabled{cursor:default}',
      '.dsh-notify-volume-val{min-width:36px;text-align:right;font-size:13px;line-height:20px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}',
      '.dsh-notify-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
      '.dsh-notify-btn{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 14px;border:none;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;cursor:pointer;transition:background-color .12s ease}',
      '@media (hover:hover){.dsh-notify-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}',
      '.dsh-notify-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}',
      '.dsh-notify-btn:disabled{opacity:0.45;cursor:default}',
      '.dsh-notify-btn-ghost{margin-left:auto;background:transparent;color:var(--dsw-alias-label-secondary)}',
      '.dsh-notify-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0}',
      '.dsh-notify-dot-completed{background:var(--dsw-alias-state-success-primary)}',
      '.dsh-notify-dot-approval{background:var(--dsw-alias-state-warn-primary)}',
      '.dsh-notify-dot-question{background:var(--dsw-alias-state-business-primary)}',
      '.dsh-notify-dot-error{background:var(--dsw-alias-state-error-primary)}',
      '.dsh-notify-error{margin-top:12px;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}',
      '.dsh-notify-meta{margin-top:8px;padding-top:8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
    ].join('\n')

    function createSoundPlayer() {
      let audioCtx = null

      function getContext() {
        const Ctor = window.AudioContext || window.webkitAudioContext
        if (!Ctor) return null
        if (!audioCtx || audioCtx.state === 'closed') {
          audioCtx = new Ctor()
        }
        return audioCtx
      }

      function scheduleTone(ctx, startTime, freq, duration, type, peakGain, endFreq) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = type
        osc.frequency.setValueAtTime(freq, startTime)
        if (endFreq !== undefined) {
          osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration)
        }
        gain.gain.setValueAtTime(0.0001, startTime)
        gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(startTime)
        osc.stop(startTime + duration + 0.02)
      }

      function play(kind, volume) {
        const vol = Math.max(0, Math.min(100, Number(volume) || 0))
        if (vol <= 0) return
        const ctx = getContext()
        if (!ctx) return
        const peak = (vol / 100) * 0.22

        const trigger = () => {
          const now = ctx.currentTime + 0.01
          if (kind === 'approval') {
            scheduleTone(ctx, now, 440, 0.12, 'triangle', peak * 0.9)
            scheduleTone(ctx, now + 0.11, 587.33, 0.16, 'triangle', peak)
            scheduleTone(ctx, now + 0.28, 440, 0.11, 'triangle', peak * 0.75)
            scheduleTone(ctx, now + 0.39, 587.33, 0.2, 'sine', peak * 0.9)
          } else if (kind === 'question') {
            scheduleTone(ctx, now, 659.25, 0.15, 'sine', peak * 0.85)
            scheduleTone(ctx, now + 0.13, 987.77, 0.26, 'sine', peak, 1046.5)
          } else if (kind === 'error') {
            scheduleTone(ctx, now, 523.25, 0.15, 'triangle', peak * 0.85)
            scheduleTone(ctx, now + 0.14, 392.0, 0.28, 'sine', peak * 0.9)
          } else {
            scheduleTone(ctx, now, 523.25, 0.14, 'sine', peak * 0.85)
            scheduleTone(ctx, now + 0.09, 659.25, 0.16, 'sine', peak * 0.9)
            scheduleTone(ctx, now + 0.18, 783.99, 0.28, 'sine', peak)
          }
        }

        if (ctx.state === 'suspended') {
          ctx.resume().then(trigger).catch(() => {})
        } else {
          trigger()
        }
      }

      function dispose() {
        if (audioCtx && audioCtx.state !== 'closed') {
          audioCtx.close().catch(() => {})
        }
        audioCtx = null
      }

      return { play, dispose }
    }

    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        get: () => state,
        set(patch) {
          state = typeof patch === 'function' ? patch(state) : { ...state, ...patch }
          for (const listener of listeners) listener(state)
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      }
    }

    function makeClientId() {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID()
      }
      return 'dsh-notify-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
    }

    function safeParse(raw) {
      if (typeof raw !== 'string') return null
      try {
        return JSON.parse(raw)
      } catch {
        return null
      }
    }

    async function requestJson(path, options) {
      const res = await fetch(API_BASE + path, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
      })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const text = await res.text()
      return text ? JSON.parse(text) : null
    }

    function NotifyIcon({ size = 16 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', xmlns: 'http://www.w3.org/2000/svg' },
        h('path', {
          d: 'M12 5.66667C12 4.6058 11.5786 3.58839 10.8284 2.83824C10.0783 2.08809 9.06087 1.66667 8 1.66667C6.93913 1.66667 5.92172 2.08809 5.17157 2.83824C4.42143 3.58839 4 4.6058 4 5.66667C4 10.3333 2 11.6667 2 11.6667H14C14 11.6667 12 10.3333 12 5.66667Z',
          stroke: 'currentColor',
          strokeWidth: '1.35',
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M9.15333 14C9.03613 14.202 8.86789 14.3698 8.66549 14.4864C8.46309 14.6029 8.23359 14.6643 8 14.6643C7.76641 14.6643 7.53691 14.6029 7.33451 14.4864C7.13211 14.3698 6.96387 14.202 6.84667 14',
          stroke: 'currentColor',
          strokeWidth: '1.35',
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        })
      )
    }

    function SwitchRow({ id, title, desc, checked, dimmed, disabled, onChange }) {
      const descId = desc && id ? 'dsh-notify-desc-' + id : undefined
      return h(
        'div',
        { className: 'dsh-notify-row' + (dimmed ? ' dsh-notify-row-disabled' : '') },
        h(
          'div',
          { className: 'dsh-notify-row-text' },
          h('div', { className: 'dsh-notify-title' }, title),
          desc ? h('div', { id: descId, className: 'dsh-notify-desc' }, desc) : null
        ),
        h(
          'button',
          {
            type: 'button',
            role: 'switch',
            'aria-checked': checked ? 'true' : 'false',
            'aria-label': title,
            'aria-describedby': descId,
            disabled: Boolean(dimmed || disabled),
            className: 'dsh-notify-switch',
            onClick: () => onChange(!checked),
          },
          h('span', { className: 'dsh-notify-switch-thumb' })
        )
      )
    }

    function createSettingsSection(store, actions) {
      return function NotifySettingsSection({ t }) {
        const [snapshot, setSnapshot] = useState(() => store.get())
        const [localVolume, setLocalVolume] = useState(() => store.get().config.volume)
        const [saving, setSaving] = useState(false)
        const [testingKind, setTestingKind] = useState(null)
        const [dismissing, setDismissing] = useState(false)
        const [error, setError] = useState(null)
        const volumeTimerRef = useRef(null)
        const draggingRef = useRef(false)

        useEffect(() => {
          return store.subscribe((next) => {
            setSnapshot(next)
            if (!draggingRef.current) setLocalVolume(next.config.volume)
          })
        }, [])

        useEffect(() => () => {
          if (volumeTimerRef.current) {
            window.clearTimeout(volumeTimerRef.current)
            volumeTimerRef.current = null
          }
        }, [])

        const cfg = snapshot.config
        const subDisabled = !cfg.enabled

        async function updateField(patch) {
          setError(null)
          setSaving(true)
          try {
            await actions.saveConfig(patch)
          } catch {
            setError(t('error.save'))
          } finally {
            setSaving(false)
          }
        }

        function handleVolumeInput(val) {
          const nextVol = Math.max(0, Math.min(100, Math.round(Number(val) || 0)))
          draggingRef.current = true
          setLocalVolume(nextVol)
          if (volumeTimerRef.current) window.clearTimeout(volumeTimerRef.current)
          volumeTimerRef.current = window.setTimeout(() => {
            volumeTimerRef.current = null
            void updateField({ volume: nextVol })
          }, 250)
        }

        function handleVolumeCommit(val) {
          const nextVol = Math.max(0, Math.min(100, Math.round(Number(val) || 0)))
          if (volumeTimerRef.current) {
            window.clearTimeout(volumeTimerRef.current)
            volumeTimerRef.current = null
          }
          draggingRef.current = false
          setLocalVolume(nextVol)
          void updateField({ volume: nextVol })
          if (nextVol > 0) actions.previewSound('completed', nextVol)
        }

        async function handleTest(kind) {
          setError(null)
          setTestingKind(kind)
          try {
            await actions.sendTest(kind)
          } catch {
            setError(t('error.test'))
          } finally {
            setTestingKind(null)
          }
        }

        async function handleDismissAll() {
          setError(null)
          setDismissing(true)
          try {
            await actions.dismissAll()
          } catch {
            setError(t('error.dismiss'))
          } finally {
            setDismissing(false)
          }
        }

        const caps = snapshot.capabilities
        const baseCapText = caps
          ? (caps.nativeOverlay
            ? (caps.platform === 'darwin' ? t('status.native.darwin') : t('status.native'))
            : t('status.web'))
          : null
        const remoteCapText = caps && caps.remoteMode
          ? (caps.remoteHostName ? t('status.remote') + ' (' + caps.remoteHostName + ')' : t('status.remote'))
          : null
        const capabilityText = baseCapText
          ? (remoteCapText ? baseCapText + ' · ' + remoteCapText : baseCapText)
          : null

        return h(
          'div',
          { className: 'dsh-notify-section' },
          h(
            'div',
            { className: 'dsh-notify-group' },
            h('h3', { className: 'dsh-notify-group-title' }, t('group.behavior')),
            h(
              'div',
              { className: 'dsh-notify-card' },
              h(SwitchRow, {
                id: 'enabled',
                title: t('enabled.title'),
                desc: t('enabled.desc'),
                checked: cfg.enabled,
                dimmed: false,
                disabled: saving,
                onChange: (next) => { void updateField({ enabled: next }) },
              }),
              h(SwitchRow, {
                id: 'muteForeground',
                title: t('muteForeground.title'),
                desc: t('muteForeground.desc'),
                checked: cfg.muteForegroundSession,
                dimmed: subDisabled,
                disabled: saving,
                onChange: (next) => { void updateField({ muteForegroundSession: next }) },
              }),
              h(SwitchRow, {
                id: 'muteSubagent',
                title: t('muteSubagent.title'),
                desc: t('muteSubagent.desc'),
                checked: cfg.muteSubagent,
                dimmed: subDisabled,
                disabled: saving,
                onChange: (next) => { void updateField({ muteSubagent: next }) },
              }),
              h(SwitchRow, {
                id: 'muteUngrouped',
                title: t('muteUngrouped.title'),
                desc: t('muteUngrouped.desc'),
                checked: cfg.muteUngrouped,
                dimmed: subDisabled,
                disabled: saving,
                onChange: (next) => { void updateField({ muteUngrouped: next }) },
              }),
              h(SwitchRow, {
                id: 'persistent',
                title: t('persistent.title'),
                desc: t('persistent.desc'),
                checked: cfg.persistent,
                dimmed: subDisabled,
                disabled: saving,
                onChange: (next) => { void updateField({ persistent: next }) },
              })
            )
          ),
          h(
            'div',
            { className: 'dsh-notify-group' },
            h('h3', { className: 'dsh-notify-group-title' }, t('group.sound')),
            h(
              'div',
              { className: 'dsh-notify-card' },
              h(
                'div',
                { className: 'dsh-notify-row' + (subDisabled ? ' dsh-notify-row-disabled' : '') },
                h(
                  'div',
                  { className: 'dsh-notify-row-text' },
                  h('div', { className: 'dsh-notify-title' }, t('volume.title')),
                  h('div', { className: 'dsh-notify-desc' }, t('volume.desc'))
                ),
                h(
                  'div',
                  { className: 'dsh-notify-slider-wrap' },
                  h('input', {
                    type: 'range',
                    min: 0,
                    max: 100,
                    step: 1,
                    value: localVolume,
                    disabled: subDisabled,
                    'aria-label': t('volume.title'),
                    className: 'dsh-notify-slider',
                    style: {
                      background: 'linear-gradient(to right, var(--dsw-alias-state-business-primary) 0%, var(--dsw-alias-state-business-primary) ' + localVolume + '%, var(--dsw-alias-border-l3) ' + localVolume + '%, var(--dsw-alias-border-l3) 100%)',
                    },
                    onChange: (e) => handleVolumeInput(e.target.value),
                    onPointerUp: (e) => handleVolumeCommit(e.target.value),
                    onKeyUp: (e) => {
                      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown') {
                        handleVolumeCommit(e.target.value)
                      }
                    },
                  }),
                  h('span', { className: 'dsh-notify-volume-val' }, localVolume + '%')
                )
              ),
              h(
                'div',
                { className: 'dsh-notify-row dsh-notify-row-stack' + (subDisabled ? ' dsh-notify-row-disabled' : '') },
                h(
                  'div',
                  { className: 'dsh-notify-row-text' },
                  h('div', { className: 'dsh-notify-title' }, t('test.title')),
                  h('div', { className: 'dsh-notify-desc' }, t('test.desc'))
                ),
                h(
                  'div',
                  { className: 'dsh-notify-actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-notify-btn',
                      disabled: subDisabled || testingKind !== null,
                      onClick: () => { void handleTest('completed') },
                    },
                    h('span', { className: 'dsh-notify-dot dsh-notify-dot-completed', 'aria-hidden': 'true' }),
                    t('test.completed')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-notify-btn',
                      disabled: subDisabled || testingKind !== null,
                      onClick: () => { void handleTest('approval') },
                    },
                    h('span', { className: 'dsh-notify-dot dsh-notify-dot-approval', 'aria-hidden': 'true' }),
                    t('test.approval')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-notify-btn',
                      disabled: subDisabled || testingKind !== null,
                      onClick: () => { void handleTest('question') },
                    },
                    h('span', { className: 'dsh-notify-dot dsh-notify-dot-question', 'aria-hidden': 'true' }),
                    t('test.question')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-notify-btn',
                      disabled: subDisabled || testingKind !== null,
                      onClick: () => { void handleTest('error') },
                    },
                    h('span', { className: 'dsh-notify-dot dsh-notify-dot-error', 'aria-hidden': 'true' }),
                    t('test.error')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-notify-btn dsh-notify-btn-ghost',
                      disabled: dismissing,
                      onClick: () => { void handleDismissAll() },
                    },
                    t('test.dismissAll')
                  )
                )
              )
            )
          ),
          (error || snapshot.loadError)
            ? h('div', { className: 'dsh-notify-error', role: 'alert' }, error || t('error.load'))
            : null,
          capabilityText ? h('div', { className: 'dsh-notify-meta' }, capabilityText) : null
        )
      }
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, LOCALES), 'dsh-notify: locale')
      const t = ctx.locale.bind(NS)

      ctx.effect(() => {
        const style = document.createElement('style')
        style.setAttribute('data-dsh-notify', '')
        style.textContent = STYLES
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'dsh-notify: styles')

      const sound = createSoundPlayer()
      ctx.effect(() => () => { sound.dispose() }, 'dsh-notify: audio')

      const store = createStore({
        config: { ...DEFAULT_CONFIG },
        capabilities: null,
        loadError: false,
      })

      const clientId = makeClientId()

      function getActiveSessionId() {
        const list = ctx.sessions.list.getSnapshot()
        if (!list || !list.byId) return null
        const rows = Object.values(list.byId)
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]
          if (row && row.retainedBy && (row.retainedBy.mainView || 0) > 0) return row.id
        }
        return null
      }

      function getThemeScheme() {
        const themeService = ctx.get('theme')
        const resolved = themeService && typeof themeService.getTheme === 'function'
          ? themeService.getTheme()?.active?.colorScheme
          : null
        if (resolved === 'dark' || resolved === 'light') return resolved
        return document.body && document.body.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'
      }

      function readClientState() {
        const panelInfo = ctx.layout.panelInfo.getSnapshot()
        const localeSnap = ctx.locale.getSnapshot()
        return {
          clientId,
          focused: typeof document.hasFocus === 'function' ? document.hasFocus() : false,
          visible: document.visibilityState === 'visible',
          activeSessionId: getActiveSessionId(),
          activePanelId: panelInfo ? (panelInfo.activePanelId ?? null) : null,
          settingsOpen: Boolean(document.querySelector('[data-shortcut-modal="settings"]')),
          theme: getThemeScheme(),
          locale: localeSnap ? localeSnap.active : 'zh',
        }
      }

      function closeSettingsModalIfOpen() {
        if (!document.querySelector('[data-shortcut-modal="settings"]')) return
        document.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          bubbles: true,
          cancelable: true,
        }))
      }

      function focusSession(sessionId) {
        closeSettingsModalIfOpen()
        try { ctx.layout.selectPanel(null) } catch {}
        const currentId = getActiveSessionId()
        if (sessionId && sessionId !== currentId) {
          try { ctx.uiWorkspace.openSession(sessionId) } catch {}
        }
        if (typeof document.hasFocus === 'function' && !document.hasFocus()) {
          try { window.focus() } catch {}
        }
      }

      const activeWebNotifications = new Map()

      function closeWebNotifications(sessionId, all) {
        if (all) {
          for (const n of activeWebNotifications.values()) {
            try { n.close() } catch {}
          }
          activeWebNotifications.clear()
          return
        }
        if (sessionId && activeWebNotifications.has(sessionId)) {
          try { activeWebNotifications.get(sessionId).close() } catch {}
          activeWebNotifications.delete(sessionId)
        }
      }

      function showWebNotification(payload) {
        if (typeof Notification === 'undefined') return
        const show = () => {
          const kind = payload.kind || 'completed'
          const title = payload.title || t('fallback.' + kind)
          const body = payload.body || ''
          const key = payload.sessionId || payload.id || 'dsh-notify'
          const n = new Notification(title, {
            body,
            tag: key,
            requireInteraction: Boolean(
              payload.persistent !== undefined ? payload.persistent : store.get().config.persistent
            ),
          })
          activeWebNotifications.set(key, n)
          n.onclose = () => {
            if (activeWebNotifications.get(key) === n) activeWebNotifications.delete(key)
          }
          n.onclick = () => {
            n.close()
            focusSession(payload.sessionId)
          }
        }
        if (Notification.permission === 'granted') {
          show()
        } else if (Notification.permission === 'default') {
          Notification.requestPermission().then((perm) => {
            if (perm === 'granted') show()
          }).catch(() => {})
        }
      }

      let reportTimer = null
      let retryStateTimer = null
      let stateRetryCount = 0
      let stateActive = false
      let lastSentJson = ''

      function clearStateRetry() {
        if (retryStateTimer !== null) {
          window.clearTimeout(retryStateTimer)
          retryStateTimer = null
        }
      }

      function postState(force) {
        if (!stateActive) return
        const payload = readClientState()
        const serialized = JSON.stringify(payload)
        if (!force && serialized === lastSentJson) return
        clearStateRetry()
        lastSentJson = serialized
        fetch(API_BASE + '/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: serialized,
        })
          .then((res) => {
            if (!stateActive) return
            if (res.ok) {
              stateRetryCount = 0
              return
            }
            if (lastSentJson === serialized) {
              lastSentJson = ''
              scheduleStateRetry()
            }
          })
          .catch(() => {
            if (!stateActive) return
            if (lastSentJson === serialized) {
              lastSentJson = ''
              scheduleStateRetry()
            }
          })
      }

      function scheduleStateRetry() {
        if (!stateActive || retryStateTimer !== null || stateRetryCount >= 3) return
        const delay = 2000 * Math.pow(2, stateRetryCount)
        stateRetryCount += 1
        retryStateTimer = window.setTimeout(() => {
          retryStateTimer = null
          postState(true)
        }, delay)
      }

      function scheduleReport() {
        if (reportTimer) window.clearTimeout(reportTimer)
        reportTimer = window.setTimeout(() => {
          reportTimer = null
          postState(false)
        }, 80)
      }

      ctx.effect(() => {
        stateActive = true
        const offSessions = ctx.sessions.list.subscribe(scheduleReport)
        const offPanel = ctx.layout.panelInfo.subscribe(scheduleReport)
        const offTheme = ctx.on('theme/change', scheduleReport)
        const offLocale = ctx.on('locale/change', scheduleReport)
        const offConnReset = ctx.on('connection/reset', () => {
          stateRetryCount = 0
          postState(true)
        })
        const onFocus = () => scheduleReport()
        const onBlur = () => scheduleReport()
        const onVisibility = () => scheduleReport()
        window.addEventListener('focus', onFocus)
        window.addEventListener('blur', onBlur)
        document.addEventListener('focusin', onFocus)
        document.addEventListener('visibilitychange', onVisibility)

        let lastSettingsOpen = Boolean(document.querySelector('[data-shortcut-modal="settings"]'))
        let modalCheckTimer = null
        const observer = typeof MutationObserver !== 'undefined' && document.body
          ? new MutationObserver(() => {
              if (modalCheckTimer) return
              modalCheckTimer = window.setTimeout(() => {
                modalCheckTimer = null
                const nextOpen = Boolean(document.querySelector('[data-shortcut-modal="settings"]'))
                if (nextOpen !== lastSettingsOpen) {
                  lastSettingsOpen = nextOpen
                  scheduleReport()
                }
              }, 120)
            })
          : null
        // Settings modal portals directly into document.body; childList avoids firing on every streamed token
        if (observer && document.body) observer.observe(document.body, { childList: true })

        postState(false)

        return () => {
          stateActive = false
          clearStateRetry()
          if (reportTimer) {
            window.clearTimeout(reportTimer)
            reportTimer = null
          }
          if (modalCheckTimer) {
            window.clearTimeout(modalCheckTimer)
            modalCheckTimer = null
          }
          offSessions()
          offPanel()
          offTheme()
          offLocale()
          offConnReset()
          window.removeEventListener('focus', onFocus)
          window.removeEventListener('blur', onBlur)
          document.removeEventListener('focusin', onFocus)
          document.removeEventListener('visibilitychange', onVisibility)
          if (observer) observer.disconnect()
        }
      }, 'dsh-notify: foreground state')

      ctx.effect(() => {
        let disposed = false
        let es = null
        let reconnectTimer = null
        let retryDelay = 1000

        function fetchConfig(reportError) {
          requestJson('/config', { method: 'GET' })
            .then((data) => {
              if (disposed || !data) return
              store.set((prev) => ({
                ...prev,
                config: { ...DEFAULT_CONFIG, ...(data.config || data) },
                capabilities: data.capabilities ?? prev.capabilities,
                loadError: false,
              }))
            })
            .catch(() => {
              if (reportError && !disposed) store.set({ loadError: true })
            })
        }

        fetchConfig(true)

        function handleInit(data) {
          store.set((prev) => ({
            ...prev,
            config: { ...DEFAULT_CONFIG, ...(data.config || prev.config) },
            capabilities: data.capabilities ?? prev.capabilities,
            loadError: false,
          }))
        }

        function handleConfig(data) {
          const nextCfg = data.config || data
          store.set((prev) => ({
            ...prev,
            config: { ...DEFAULT_CONFIG, ...prev.config, ...nextCfg },
            loadError: false,
          }))
        }

        function handleNotify(payload) {
          const n = payload.notification || payload
          const vol = n.volume !== undefined ? n.volume : store.get().config.volume
          if (n.playSound !== false) sound.play(n.kind || 'completed', vol)
          if (n.useWebFallback) showWebNotification(n)
        }

        function scheduleReconnect() {
          if (disposed || reconnectTimer !== null) return
          const delay = retryDelay
          retryDelay = Math.min(retryDelay * 2, 30_000)
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null
            connectSse()
          }, delay)
        }

        function connectSse() {
          if (disposed || typeof EventSource === 'undefined') return
          if (es) {
            try { es.close() } catch {}
            es = null
          }
          const nextEs = new EventSource(EVENTS_PATH + '?clientId=' + encodeURIComponent(clientId))
          es = nextEs
          nextEs.onmessage = (e) => {
            if (disposed || es !== nextEs) return
            const data = safeParse(e.data)
            if (!data || typeof data !== 'object') return
            if (data.type === 'init') handleInit(data)
            else if (data.type === 'config') handleConfig(data)
            else if (data.type === 'notify') handleNotify(data)
            else if (data.type === 'dismiss') closeWebNotifications(data.sessionId, Boolean(data.all))
            else if (data.type === 'focus-session') focusSession(data.sessionId)
          }
          nextEs.addEventListener('open', () => {
            if (disposed || es !== nextEs) return
            retryDelay = 1000
            postState(true)
          })
          nextEs.onerror = () => {
            if (disposed || es !== nextEs) return
            // Non-200 responses (e.g. 404/503 during plugin reload) permanently move EventSource to CLOSED
            if (nextEs.readyState === EventSource.CLOSED) {
              es = null
              scheduleReconnect()
            }
          }
        }

        const offConnReset = ctx.on('connection/reset', () => {
          if (disposed) return
          fetchConfig(false)
          if (!es || (typeof EventSource !== 'undefined' && es.readyState === EventSource.CLOSED)) {
            if (reconnectTimer !== null) {
              window.clearTimeout(reconnectTimer)
              reconnectTimer = null
            }
            retryDelay = 1000
            connectSse()
          }
        })

        connectSse()

        return () => {
          disposed = true
          offConnReset()
          if (reconnectTimer !== null) {
            window.clearTimeout(reconnectTimer)
            reconnectTimer = null
          }
          closeWebNotifications('', true)
          if (es) {
            es.close()
            es = null
          }
        }
      }, 'dsh-notify: sse')

      function getSessionMeta(sessionId) {
        const list = ctx.sessions.list.getSnapshot()
        const byId = list && list.byId ? list.byId : null
        const row = byId ? byId[sessionId] : null
        const title = (row && (row.displayTitle || row.title)) || ''
        const isSubagent = Boolean(row && row.origin === 'subagent')
        let isUngrouped = false
        const wsService = typeof ctx.get === 'function' ? ctx.get('workspaces') : null
        const wsSnap = wsService && wsService.list && typeof wsService.list.getSnapshot === 'function'
          ? wsService.list.getSnapshot()
          : null
        if (sessionId && wsSnap && wsSnap.phase === 'ready' && Array.isArray(wsSnap.items)) {
          let rootId = sessionId
          let cur = row
          const seen = new Set([sessionId])
          while (cur && typeof cur.parentId === 'string' && cur.parentId.length > 0) {
            const parentId = cur.parentId
            if (seen.has(parentId)) break
            seen.add(parentId)
            rootId = parentId
            cur = byId ? byId[parentId] : null
          }
          const grouped = wsSnap.items.some((ws) =>
            Array.isArray(ws && ws.sessionIds) &&
            (ws.sessionIds.includes(sessionId) || (rootId !== sessionId && ws.sessionIds.includes(rootId)))
          )
          isUngrouped = !grouped
        }
        return { title, isSubagent, isUngrouped }
      }

      function resolveClientDisplayReason(req) {
        const localeSnap = ctx.locale.getSnapshot()
        const loc = localeSnap && typeof localeSnap.active === 'string' && localeSnap.active.toLowerCase().startsWith('en') ? 'en' : 'zh'
        const dr = req && req.displayReason
        if (dr && typeof dr === 'object') {
          if (typeof dr[loc] === 'string' && dr[loc].trim()) return dr[loc].trim()
          if (typeof dr.zh === 'string' && dr.zh.trim()) return dr.zh.trim()
          if (typeof dr.en === 'string' && dr.en.trim()) return dr.en.trim()
        }
        if (typeof req?.reason === 'string' && req.reason.trim()) return req.reason.trim()
        return ''
      }

      function postRemoteEvent(payload) {
        fetch(API_BASE + '/remote-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => {})
      }

      function getRemoteAssistantText(sessionId) {
        if (!sessionId || typeof ctx.sessions?.binding !== 'function') return ''
        try {
          const entries = ctx.sessions.binding(sessionId)?.eventSource?.getSnapshot?.()?.entries
          if (!Array.isArray(entries)) return ''
          for (let i = entries.length - 1; i >= 0; i -= 1) {
            const ev = entries[i]?.event
            if (ev?.type !== 'assistant/message') continue
            const blocks = ev.data?.message?.content
            if (!Array.isArray(blocks)) continue
            const text = blocks
              .filter((b) => b?.type === 'text' && typeof b.text === 'string')
              .map((b) => b.text)
              .join('\n\n')
              .trim()
            if (text) return text.slice(0, 600)
          }
        } catch {}
        return ''
      }

      ctx.effect(() => {
        const uiSession = ctx.uiSession || (typeof ctx.get === 'function' ? ctx.get('uiSession') : null)
        const remote = ctx.remote || (typeof ctx.get === 'function' ? ctx.get('remote') : null)
        if (!uiSession || !uiSession.sessionStatus) return undefined

        let stopBridge = null

        function startBridge() {
          if (stopBridge) return
          const prevStatus = new Map()
          const recentErrors = new Map()

          // Seed initial snapshot so page reload in remote mode does not replay existing sessions
          const initialSnap = uiSession.sessionStatus.getSnapshot()
          if (initialSnap && typeof initialSnap.forEach === 'function') {
            initialSnap.forEach((st, sid) => {
              prevStatus.set(sid, {
                running: st ? st.running : undefined,
                interactionKey: st && st.pendingInteraction && typeof st.pendingInteraction.key === 'string'
                  ? st.pendingInteraction.key
                  : '',
              })
            })
          }

          const offStatus = uiSession.sessionStatus.subscribe(() => {
            const snap = uiSession.sessionStatus.getSnapshot()
            if (!snap || typeof snap.forEach !== 'function') return
            const seen = new Set()
            snap.forEach((st, sessionId) => {
              seen.add(sessionId)
              const prev = prevStatus.get(sessionId)
              const nextRunning = st ? st.running : undefined
              const nextInteraction = st ? st.pendingInteraction : undefined
              const nextKey = nextInteraction && typeof nextInteraction.key === 'string' ? nextInteraction.key : ''

              if (nextInteraction && nextKey && nextKey !== (prev ? prev.interactionKey : '')) {
                let kind = 'question'
                let body = ''
                if (nextInteraction.kind === 'approval') {
                  kind = 'approval'
                  const toolPart = nextInteraction.toolName ? '[' + nextInteraction.toolName + '] ' : ''
                  const reason = resolveClientDisplayReason(nextInteraction)
                  body = reason ? toolPart + reason : toolPart
                } else {
                  const questions = Array.isArray(nextInteraction.questions) ? nextInteraction.questions : []
                  const isApprovalIntent = questions.some((q) => q && q.intent && q.intent.kind === 'approval')
                  kind = isApprovalIntent ? 'approval' : 'question'
                  const first = questions[0]
                  body = first ? [first.header, first.question].filter(Boolean).join(': ') : ''
                }
                const meta = getSessionMeta(sessionId)
                postRemoteEvent({
                  action: 'notify',
                  eventKey: 'interaction:' + sessionId + ':' + nextKey,
                  kind,
                  sessionId,
                  title: meta.title,
                  body,
                  isSubagent: meta.isSubagent,
                  isUngrouped: meta.isUngrouped,
                })
              } else if (!nextKey && prev && prev.interactionKey) {
                postRemoteEvent({
                  action: 'dismiss',
                  eventKey: 'dismiss:' + sessionId + ':' + prev.interactionKey,
                  sessionId,
                })
              }

              if (prev && prev.running === true && nextRunning === false) {
                const hadRecentError = Date.now() - (recentErrors.get(sessionId) || 0) < 2000
                if (!nextKey && !hadRecentError) {
                  const failed = Boolean(st && st.completionFailed)
                  const kind = failed ? 'error' : 'completed'
                  if (failed) recentErrors.set(sessionId, Date.now())
                  const meta = getSessionMeta(sessionId)
                  postRemoteEvent({
                    action: 'notify',
                    eventKey: kind + ':' + sessionId + ':' + Math.floor(Date.now() / 2000),
                    kind,
                    sessionId,
                    title: meta.title,
                    body: failed ? '' : getRemoteAssistantText(sessionId),
                    isSubagent: meta.isSubagent,
                    isUngrouped: meta.isUngrouped,
                  })
                }
              }

              prevStatus.set(sessionId, { running: nextRunning, interactionKey: nextKey })
            })

            for (const [sessionId, prev] of prevStatus) {
              if (seen.has(sessionId)) continue
              prevStatus.delete(sessionId)
              recentErrors.delete(sessionId)
              if (prev && prev.interactionKey) {
                postRemoteEvent({
                  action: 'dismiss',
                  eventKey: 'dismiss:' + sessionId + ':' + prev.interactionKey,
                  sessionId,
                })
              }
            }
          })

          const offError = remote && typeof remote.$on === 'function'
            ? remote.$on('api-session/error', (sessionId, message) => {
                if (!sessionId) return
                recentErrors.set(sessionId, Date.now())
                const meta = getSessionMeta(sessionId)
                const msg = typeof message === 'string' ? message : ''
                postRemoteEvent({
                  action: 'notify',
                  eventKey: 'error:' + sessionId + ':' + msg.slice(0, 48),
                  kind: 'error',
                  sessionId,
                  title: meta.title,
                  body: msg,
                  isSubagent: meta.isSubagent,
                  isUngrouped: meta.isUngrouped,
                })
              })
            : null

          stopBridge = () => {
            stopBridge = null
            offStatus()
            if (typeof offError === 'function') offError()
            prevStatus.clear()
            recentErrors.clear()
          }
        }

        function syncRemoteBridge(state) {
          if (state.capabilities && state.capabilities.remoteMode) {
            startBridge()
          } else if (stopBridge) {
            stopBridge()
          }
        }

        syncRemoteBridge(store.get())
        const offStore = store.subscribe(syncRemoteBridge)
        return () => {
          offStore()
          if (stopBridge) stopBridge()
        }
      }, 'dsh-notify: remote session bridge')

      const actions = {
        async saveConfig(patch) {
          const data = await requestJson('/config', {
            method: 'POST',
            body: JSON.stringify(patch),
          })
          const nextCfg = (data && data.config) || { ...store.get().config, ...patch }
          store.set((prev) => ({
            ...prev,
            config: { ...DEFAULT_CONFIG, ...prev.config, ...nextCfg },
            loadError: false,
          }))
        },
        async sendTest(kind) {
          const caps = store.get().capabilities
          if (!caps?.nativeOverlay && typeof Notification !== 'undefined' && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => {})
          }
          await requestJson('/test', {
            method: 'POST',
            body: JSON.stringify({ kind }),
          })
        },
        async dismissAll() {
          await requestJson('/dismiss-all', {
            method: 'POST',
            body: '{}',
          })
        },
        previewSound(kind, vol) {
          sound.play(kind, vol)
        },
      }

      const NotifySettingsSection = createSettingsSection(store, actions)

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: NS,
        order: 30,
        label: () => t('nav'),
        locale: NS,
      }, NotifySettingsSection))

      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: NS,
        inline: true,
        locale: NS,
      }, NotifyIcon))
    }

    return {
      name: '@dawn2766/dsh-plugin-notify',
      inject: ['slots', 'locale', 'layout', 'sessions', 'uiWorkspace', 'uiSession', 'uiSession.sessionStatus', 'remote'],
      apply,
    }
  },
})
