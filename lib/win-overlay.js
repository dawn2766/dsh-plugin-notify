import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_SCRIPT = join(__dirname, 'win-toast-host.ps1')
const PS5_EXE = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'

/**
 * Lazy single-process Windows PowerShell 5.1 WinForms topmost toast host.
 * Communicates via UTF-8 NDJSON over stdin/stdout and auto-exits when idle.
 */
export function createWinOverlay({
  onClick,
  onDismiss,
  onFallback,
  logger,
  scriptPath = DEFAULT_SCRIPT,
  idleTimeoutMs = 60_000,
} = {}) {
  const isWindows = process.platform === 'win32'
  const executable = isWindows && existsSync(PS5_EXE) ? PS5_EXE : 'powershell.exe'
  const available = isWindows && existsSync(scriptPath)

  let child = null
  let ready = false
  let disposed = false
  let disabledByFailure = false
  let stdoutBuf = ''
  let pendingQueue = []

  function drainFallbackQueue() {
    if (pendingQueue.length === 0) return
    const failed = pendingQueue.filter((item) => item.notification).map((item) => item.notification)
    pendingQueue = []
    if (failed.length > 0) {
      try { onFallback?.(failed) } catch (err) { logger?.warn?.('dsh-notify: onFallback failed', err) }
    }
  }

  function handleLine(raw) {
    const line = raw.trim()
    if (!line) return
    let msg
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    if (msg.type === 'ready') {
      ready = true
      flushPending()
      return
    }
    if (msg.type === 'clicked') {
      try { onClick?.(msg.sessionId || '') } catch (err) { logger?.warn?.('dsh-notify: onClick failed', err) }
      return
    }
    if (msg.type === 'dismissed') {
      try { onDismiss?.(msg.sessionId || '') } catch (err) { logger?.warn?.('dsh-notify: onDismiss failed', err) }
    }
  }

  function flushPending() {
    if (!child || !child.stdin || child.stdin.destroyed) return
    while (pendingQueue.length > 0) {
      const item = pendingQueue.shift()
      try {
        child.stdin.write(item.line)
      } catch {
        if (item.notification) pendingQueue.unshift(item)
        break
      }
    }
  }

  function ensureStarted() {
    if (disposed || !available || disabledByFailure) return false
    if (child && !child.killed) return true

    ready = false
    stdoutBuf = ''
    try {
      const proc = spawn(
        executable,
        [
          '-NoProfile',
          '-NonInteractive',
          '-STA',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptPath,
          '-IdleTimeoutMs',
          String(idleTimeoutMs),
        ],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        },
      )
      child = proc

      // Prevent async EPIPE on stdin from becoming an uncaught Host exception
      proc.stdin.on('error', () => {
        if (child === proc) {
          child = null
          ready = false
        }
      })

      proc.stdout.setEncoding('utf8')
      proc.stdout.on('data', (chunk) => {
        stdoutBuf += chunk
        let idx
        while ((idx = stdoutBuf.indexOf('\n')) !== -1) {
          const line = stdoutBuf.slice(0, idx)
          stdoutBuf = stdoutBuf.slice(idx + 1)
          handleLine(line)
        }
      })

      let stderrTail = ''
      proc.stderr.setEncoding('utf8')
      proc.stderr.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk).slice(-500)
      })

      proc.on('error', (err) => {
        if (child === proc) child = null
        ready = false
        disabledByFailure = true
        logger?.warn?.('dsh-notify: win overlay spawn error, falling back to web notifications', err)
        drainFallbackQueue()
      })

      proc.on('exit', (code) => {
        if (child === proc) child = null
        const wasReady = ready
        ready = false
        if (!disposed && !wasReady && code !== 0) {
          disabledByFailure = true
          logger?.warn?.(`dsh-notify: win overlay exited early (code=${code}): ${stderrTail.trim()}`)
          drainFallbackQueue()
        }
      })

      return true
    } catch (err) {
      disabledByFailure = true
      logger?.warn?.('dsh-notify: failed to launch win overlay', err)
      drainFallbackQueue()
      return false
    }
  }

  function send(payload, allowSpawn, notification = null) {
    if (disposed || !available || disabledByFailure) return false
    if (!child) {
      if (!allowSpawn) return false
      if (!ensureStarted()) return false
    }
    const line = `${JSON.stringify(payload)}\n`
    if (!ready) {
      pendingQueue.push({ line, notification })
      return true
    }
    try {
      if (child && child.stdin && !child.stdin.destroyed && child.stdin.writable) {
        child.stdin.write(line)
        return true
      }
    } catch {}

    // Child may have just exited on idle timeout; retry once with a fresh process
    if (allowSpawn) {
      child = null
      ready = false
      if (ensureStarted()) {
        pendingQueue.push({ line, notification })
        return true
      }
    }
    return false
  }

  return {
    get supported() {
      return available && !disabledByFailure
    },
    show(notification) {
      return send({ cmd: 'show', ...notification }, true, notification)
    },
    dismiss(sessionId) {
      if (!sessionId) return false
      return send({ cmd: 'dismiss', sessionId }, false)
    },
    dismissAll() {
      return send({ cmd: 'dismissAll' }, false)
    },
    dispose() {
      disposed = true
      pendingQueue = []
      const proc = child
      child = null
      ready = false
      if (!proc) return
      try {
        if (proc.stdin && !proc.stdin.destroyed && proc.stdin.writable) {
          proc.stdin.write('{"cmd":"quit"}\n')
          proc.stdin.end()
        }
      } catch {}
      const killTimer = setTimeout(() => {
        try {
          if (!proc.killed) proc.kill()
        } catch {}
      }, 1000)
      killTimer.unref?.()
    },
  }
}
