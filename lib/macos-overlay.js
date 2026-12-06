import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const TERMINAL_NOTIFIER_CANDIDATES = [
  '/opt/homebrew/bin/terminal-notifier',
  '/usr/local/bin/terminal-notifier',
]

const DEFAULT_OSASCRIPT = '/usr/bin/osascript'

// Pass all user text through argv to avoid AppleScript quoting/injection issues.
const OSASCRIPT_NOTIFY = [
  'on run argv',
  '  set msg to item 1 of argv',
  '  set ttl to item 2 of argv',
  '  set sub to item 3 of argv',
  '  if sub is not "" then',
  '    display notification msg with title ttl subtitle sub',
  '  else',
  '    display notification msg with title ttl',
  '  end if',
  'end run',
].join('\n')

function sanitizeText(value, fallback = '') {
  if (value == null) return fallback
  const cleaned = String(value)
    .replace(/[\r\n\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || fallback
}

function escapeLeadingDash(text) {
  // terminal-notifier parses values starting with '-' as CLI flags unless escaped.
  return text.startsWith('-') ? `\\${text}` : text
}

function buildGroupId(notificationOrSessionId) {
  const raw = typeof notificationOrSessionId === 'string'
    ? notificationOrSessionId
    : (notificationOrSessionId?.sessionId || notificationOrSessionId?.id || 'default')
  const key = sanitizeText(raw, 'default').replace(/\s+/g, '_')
  return `dsh-notify:${key}`
}

function defaultWhichTerminalNotifier(envPath = process.env.PATH || '', exists = existsSync) {
  for (const candidate of TERMINAL_NOTIFIER_CANDIDATES) {
    try {
      if (exists(candidate)) return candidate
    } catch {}
  }
  for (const dir of String(envPath).split(':')) {
    if (!dir) continue
    const candidate = join(dir, 'terminal-notifier')
    try {
      if (exists(candidate)) return candidate
    } catch {}
  }
  return null
}

/**
 * macOS native notification adapter.
 * Uses terminal-notifier when installed (supports group replace/dismiss), otherwise
 * falls back to built-in /usr/bin/osascript without sound (client Web Audio plays chimes).
 */
export function createMacOverlay({
  onClick,
  onDismiss,
  onFallback,
  logger,
  platform = process.platform,
  spawnImpl,
  execFileImpl,
  whichTerminalNotifier,
  osascriptPath = DEFAULT_OSASCRIPT,
  activateBundleId,
} = {}) {
  const isMac = platform === 'darwin'
  const available = isMac

  let notifierBin = null
  if (isMac) {
    if (typeof whichTerminalNotifier === 'function') {
      try { notifierBin = whichTerminalNotifier() || null } catch { notifierBin = null }
    } else if (typeof whichTerminalNotifier === 'string') {
      notifierBin = whichTerminalNotifier || null
    } else if (whichTerminalNotifier === undefined) {
      notifierBin = defaultWhichTerminalNotifier()
    }
  }

  const activeProcs = new Set()
  let disposed = false
  let disabledByFailure = false

  function triggerFallback(notification) {
    if (!notification) return
    try {
      onFallback?.([notification])
    } catch (err) {
      logger?.warn?.('dsh-notify: onFallback failed', err)
    }
  }

  function handleNotifierStdout(stdout, sessionId) {
    const text = String(stdout || '').trim().toLowerCase()
    if (!text) return
    if (text.includes('clicked') || text.includes('activate')) {
      try { onClick?.(sessionId) } catch (err) { logger?.warn?.('dsh-notify: onClick failed', err) }
    } else if (text.includes('dismissed') || text.includes('@closed')) {
      try { onDismiss?.(sessionId) } catch (err) { logger?.warn?.('dsh-notify: onDismiss failed', err) }
    }
  }

  function runCommand(bin, args, { preferExecFile = false, onOutput, onFailure } = {}) {
    const useExecFile = preferExecFile
      ? (Boolean(execFileImpl) || !spawnImpl)
      : (!spawnImpl && Boolean(execFileImpl))

    if (useExecFile) {
      const run = execFileImpl || execFile
      let settled = false
      let proc = null
      try {
        proc = run(bin, args, {}, (err, stdout, stderr) => {
          if (proc) activeProcs.delete(proc)
          if (disposed || settled) return
          settled = true
          if (err) {
            onFailure?.(err, String(stderr || ''))
            return
          }
          onOutput?.(String(stdout || ''))
        })
      } catch (err) {
        if (!disposed && !settled) {
          settled = true
          onFailure?.(err, '')
        }
        return false
      }
      if (proc && typeof proc.kill === 'function') activeProcs.add(proc)
      return true
    }

    const run = spawnImpl || spawn
    let settled = false
    let proc
    try {
      proc = run(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (err) {
      if (!disposed) onFailure?.(err, '')
      return false
    }
    if (!proc) return false
    activeProcs.add(proc)

    let stdoutBuf = ''
    let stderrTail = ''
    proc.stdout?.setEncoding?.('utf8')
    proc.stdout?.on?.('data', (chunk) => {
      stdoutBuf += chunk
    })
    proc.stderr?.setEncoding?.('utf8')
    proc.stderr?.on?.('data', (chunk) => {
      stderrTail = (stderrTail + chunk).slice(-500)
    })

    proc.on?.('error', (err) => {
      activeProcs.delete(proc)
      if (disposed || settled) return
      settled = true
      onFailure?.(err, stderrTail)
    })

    const onDone = (code) => {
      activeProcs.delete(proc)
      if (disposed || settled) return
      settled = true
      if (code !== 0) {
        onFailure?.(new Error(`exit code ${code}`), stderrTail)
        return
      }
      onOutput?.(stdoutBuf)
    }
    proc.on?.('close', onDone)
    proc.on?.('exit', (code) => {
      // Fallback for mocked processes that only emit 'exit' without 'close'
      if (!proc.stdout && !proc.stderr) onDone(code)
    })

    return true
  }

  return {
    get supported() {
      return available && !disabledByFailure && !disposed
    },

    show(notification) {
      if (disposed || !available || disabledByFailure) return false

      const title = sanitizeText(notification?.title, 'DeepSeek Harness')
      const subtitle = sanitizeText(notification?.badge)
      const body = sanitizeText(notification?.body, subtitle || title)
      const sessionId = typeof notification?.sessionId === 'string' ? notification.sessionId : ''

      const onFailure = (err, stderr) => {
        disabledByFailure = true
        const detail = String(stderr || '').trim()
        logger?.warn?.(
          `dsh-notify: mac overlay failed, falling back to web notifications${detail ? `: ${detail}` : ''}`,
          err,
        )
        triggerFallback(notification)
      }

      if (notifierBin) {
        const args = [
          '-title', escapeLeadingDash(title),
          '-message', escapeLeadingDash(body),
          '-group', buildGroupId(notification),
        ]
        if (subtitle) args.push('-subtitle', escapeLeadingDash(subtitle))
        if (activateBundleId) args.push('-activate', String(activateBundleId))
        return runCommand(notifierBin, args, {
          onOutput: (stdout) => handleNotifierStdout(stdout, sessionId),
          onFailure,
        })
      }

      return runCommand(osascriptPath, ['-e', OSASCRIPT_NOTIFY, '--', body, title, subtitle], {
        onFailure,
      })
    },

    dismiss(sessionId) {
      if (!sessionId || disposed || !available || disabledByFailure || !notifierBin) return false
      return runCommand(notifierBin, ['-remove', buildGroupId(sessionId)], {
        preferExecFile: true,
        onFailure: (err, stderr) => {
          logger?.warn?.(`dsh-notify: mac overlay dismiss failed: ${String(stderr || '').trim()}`, err)
        },
      })
    },

    dismissAll() {
      if (disposed || !available || disabledByFailure || !notifierBin) return false
      return runCommand(notifierBin, ['-remove', 'ALL'], {
        preferExecFile: true,
        onFailure: (err, stderr) => {
          logger?.warn?.(`dsh-notify: mac overlay dismissAll failed: ${String(stderr || '').trim()}`, err)
        },
      })
    },

    dispose() {
      disposed = true
      for (const proc of activeProcs) {
        try {
          if (!proc.killed) proc.kill()
        } catch {}
      }
      activeProcs.clear()
    },
  }
}
