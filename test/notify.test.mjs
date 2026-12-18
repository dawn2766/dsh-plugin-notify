import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_CONFIG,
  CLIENT_STATE_TTL_MS,
  normalizeConfig,
  isSubagentSession,
  isUngroupedSession,
  shouldSuppressNotification,
  pickClientContext,
} from '../lib/config.js'
import {
  truncateText,
  summarizeAssistantText,
  formatTurnEndError,
  formatAgentError,
} from '../lib/summary.js'
import { EventEmitter } from 'node:events'
import vm from 'node:vm'
import { createMacOverlay } from '../lib/macos-overlay.js'
import { apply } from '../index.js'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')

function runTest(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`PASS ${name}`))
}

await runTest('defaults and normalizeConfig', () => {
  assert.deepEqual(DEFAULT_CONFIG, {
    enabled: true,
    muteForegroundSession: true,
    muteSubagent: true,
    muteUngrouped: false,
    persistent: true,
    volume: 60,
  })
  assert.equal(normalizeConfig({ volume: 150 }).volume, 100)
  assert.equal(normalizeConfig({ volume: -20 }).volume, 0)
  assert.equal(normalizeConfig({ volume: 'bad' }).volume, 60)
  assert.deepEqual(normalizeConfig({ enabled: false, muteUngrouped: true, volume: 42.6 }), {
    enabled: false,
    muteForegroundSession: true,
    muteSubagent: true,
    muteUngrouped: true,
    persistent: true,
    volume: 43,
  })
})

await runTest('isSubagentSession detection', () => {
  assert.equal(isSubagentSession(null), false)
  assert.equal(isSubagentSession({ header: {} }), false)
  assert.equal(isSubagentSession({ header: { origin: 'subagent' } }), true)
  assert.equal(isSubagentSession({ header: { parentSession: 's-root' } }), false)
  assert.equal(isSubagentSession({ header: { origin: 'side', parentSession: 's-root' } }), false)
  assert.equal(isSubagentSession({ header: { origin: 'rewind', parentSession: 's-root' } }), false)
  assert.equal(isSubagentSession({ header: { delegationDepth: 1 } }), true)
})

await runTest('isUngroupedSession detection', () => {
  const registry = { list: () => [{ id: 'ws-1', sessionIds: ['s-grouped'] }] }
  const sessions = {
    get(id) {
      if (id === 's-grouped') return { id: 's-grouped', header: {} }
      if (id === 's-sub-grouped') return { id: 's-sub-grouped', header: { parentSession: 's-grouped' } }
      if (id === 's-ungrouped') return { id: 's-ungrouped', header: {} }
      if (id === 's-sub-ungrouped') return { id: 's-sub-ungrouped', header: { parentSession: 's-ungrouped' } }
      return undefined
    },
  }
  // Grouped vs ungrouped
  assert.equal(isUngroupedSession('s-grouped', registry, sessions.get('s-grouped'), sessions), false)
  assert.equal(isUngroupedSession('s-ungrouped', registry, sessions.get('s-ungrouped'), sessions), true)
  // Subagent inherits root session grouping
  assert.equal(isUngroupedSession('s-sub-grouped', registry, sessions.get('s-sub-grouped'), sessions), false)
  assert.equal(isUngroupedSession('s-sub-ungrouped', registry, sessions.get('s-sub-ungrouped'), sessions), true)
  // Empty workspaces => session is ungrouped
  assert.equal(isUngroupedSession('s-ungrouped', { list: () => [] }), true)
  // Missing or throwing workspaceRegistry fails open (false)
  assert.equal(isUngroupedSession('s-ungrouped', null), false)
  assert.equal(isUngroupedSession('s-ungrouped', { list() { throw new Error('unready') } }), false)
})

await runTest('foreground session muting including sidebar tab & settings edge cases', () => {
  const now = 1_000_000
  const fgViewing = new Map([
    ['c1', { visible: true, focused: true, activePanelId: null, settingsOpen: false, activeSessionId: 's1', updatedAt: now }],
  ])
  assert.equal(shouldSuppressNotification({ config: DEFAULT_CONFIG, sessionId: 's1', clientStates: fgViewing, now }), true)
  assert.equal(shouldSuppressNotification({ config: DEFAULT_CONFIG, sessionId: 's2', clientStates: fgViewing, now }), false)

  // DSH in foreground with s1 open, but user is on a sidebar tab -> MUST still notify
  const fgOnSidebarTab = new Map([
    ['c1', { visible: true, focused: true, activePanelId: 'plugins', settingsOpen: false, activeSessionId: 's1', updatedAt: now }],
  ])
  assert.equal(shouldSuppressNotification({ config: DEFAULT_CONFIG, sessionId: 's1', clientStates: fgOnSidebarTab, now }), false)

  // DSH in foreground with s1 open, but Settings modal is open -> MUST still notify
  const fgSettingsOpen = new Map([
    ['c1', { visible: true, focused: true, activePanelId: null, settingsOpen: true, activeSessionId: 's1', updatedAt: now }],
  ])
  assert.equal(shouldSuppressNotification({ config: DEFAULT_CONFIG, sessionId: 's1', clientStates: fgSettingsOpen, now }), false)

  // Window unfocused -> MUST notify
  const bgWindow = new Map([
    ['c1', { visible: true, focused: false, activePanelId: null, settingsOpen: false, activeSessionId: 's1', updatedAt: now }],
  ])
  assert.equal(shouldSuppressNotification({ config: DEFAULT_CONFIG, sessionId: 's1', clientStates: bgWindow, now }), false)

  // Expired client state -> MUST notify
  const staleState = new Map([
    ['c1', { visible: true, focused: true, activePanelId: null, settingsOpen: false, activeSessionId: 's1', updatedAt: now - CLIENT_STATE_TTL_MS - 1 }],
  ])
  assert.equal(shouldSuppressNotification({ config: DEFAULT_CONFIG, sessionId: 's1', clientStates: staleState, now }), false)

  // Subagent filter
  assert.equal(shouldSuppressNotification({ config: DEFAULT_CONFIG, isSubagent: true, sessionId: 'sub1', clientStates: bgWindow, now }), true)
  assert.equal(shouldSuppressNotification({ config: { ...DEFAULT_CONFIG, muteSubagent: false }, isSubagent: true, sessionId: 'sub1', clientStates: bgWindow, now }), false)

  // Ungrouped session filter
  assert.equal(shouldSuppressNotification({ config: DEFAULT_CONFIG, isUngrouped: true, sessionId: 'u1', clientStates: bgWindow, now }), false)
  assert.equal(shouldSuppressNotification({ config: { ...DEFAULT_CONFIG, muteUngrouped: true }, isUngrouped: true, sessionId: 'u1', clientStates: bgWindow, now }), true)
  assert.equal(shouldSuppressNotification({ config: { ...DEFAULT_CONFIG, muteUngrouped: true }, isUngrouped: false, sessionId: 'g1', clientStates: bgWindow, now }), false)
  assert.equal(shouldSuppressNotification({ config: { ...DEFAULT_CONFIG, muteUngrouped: true }, isUngrouped: true, sessionId: 'u1', clientStates: bgWindow, now, force: true }), false)

  // Force bypasses mute
  assert.equal(shouldSuppressNotification({ config: { ...DEFAULT_CONFIG, enabled: false }, sessionId: 's1', clientStates: fgViewing, now, force: true }), false)
})

await runTest('pickClientContext chooses newest active theme and locale', () => {
  const now = 2_000_000
  const states = new Map([
    ['old', { theme: 'dark', locale: 'zh-CN', updatedAt: now - 5000 }],
    ['new', { theme: 'light', locale: 'en-US', updatedAt: now - 1000 }],
  ])
  assert.deepEqual(pickClientContext(states, now), { theme: 'light', locale: 'en' })
})

await runTest('summary: Markdown cleaning, snake_case preservation, code fallback, and error formatting', () => {
  // Preserves snake_case identifiers while stripping emphasis
  const md = '### 修复结果\n\n已修复 `win_toast_host` 中的 **边缘发虚** 问题，并保留 snake_case_var 标识符。\n\n```js\nconst a = 1\n```'
  const summary = summarizeAssistantText(md, 'zh', 88)
  assert.ok(summary.includes('win_toast_host'))
  assert.ok(summary.includes('snake_case_var'))
  assert.ok(!summary.includes('**') && !summary.includes('```'))

  // Pure code block fallback
  assert.equal(summarizeAssistantText('```ts\nexport const x = 1\n```', 'zh'), '已生成代码片段')
  assert.equal(summarizeAssistantText('```ts\nexport const x = 1\n```', 'en'), 'Generated code snippet')

  // Skips ultra-short lead-in
  const leadIn = '好的。\n\n已为您重构通知弹窗渲染逻辑并完成全部单元测试。'
  assert.ok(summarizeAssistantText(leadIn, 'zh', 88).startsWith('已为您重构通知弹窗'))

  // Clean boundary truncation
  const longText = '第一句已经交代了核心结论。第二句非常长用来测试在句子边界处截断而不是生硬地把一个词切成两半继续延长文本长度超过限制。'
  const clipped = truncateText(longText, 30)
  assert.ok(clipped.length <= 30)

  // Turn end error classification
  assert.equal(formatTurnEndError({ kind: 'completed' }, 'zh').isError, false)
  assert.equal(formatTurnEndError({ kind: 'aborted', reason: { kind: 'user' } }, 'zh').isError, false)
  assert.equal(formatTurnEndError({ kind: 'interrupted' }, 'zh').isError, false)

  const apiErr = formatTurnEndError({ kind: 'error', error: { message: 'Rate limit exceeded\n  at fetch()', code: 'RATE_LIMIT', status: 429 } }, 'en')
  assert.equal(apiErr.isError, true)
  assert.ok(apiErr.message.includes('Rate limit exceeded'))
  assert.ok(apiErr.message.includes('429'))
  assert.ok(apiErr.message.includes('RATE_LIMIT'))

  const maxTok = formatTurnEndError({ kind: 'max-tokens' }, 'zh')
  assert.equal(maxTok.isError, true)
  assert.ok(maxTok.message.includes('最大长度'))

  const blocked = formatTurnEndError({ kind: 'blocked' }, 'en')
  assert.equal(blocked.isError, true)
  assert.ok(blocked.message.includes('blocked'))

  const hookAbort = formatTurnEndError({ kind: 'aborted', reason: { kind: 'hook', reason: 'Budget exceeded' } }, 'en')
  assert.equal(hookAbort.isError, true)
  assert.ok(hookAbort.message.includes('Budget exceeded'))

  assert.ok(formatAgentError({ message: 'No model configured' }, 'en').includes('No model configured'))
})

await runTest('Host plugin lifecycle, routes, prepend waterfall, ASK_TIMED_OUT, and error events', async () => {
  const listeners = new Map()
  const listenerOpts = new Map()
  const routes = new Map()
  const webRoutes = new Map()
  const cleanups = []
  let autoConfigured = null
  let persistedConfig = null
  let failPersist = false
  let snapshotCalls = 0

  const fakeSession = {
    id: 'sess-1',
    header: {},
    snapshotEvents() {
      snapshotCalls += 1
      return [{ type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Done building plugin' }] } } }]
    },
  }
  const workspaceSessionIds = new Set(['sess-1'])
  const services = {
    settings: {
      configure(opts) {
        autoConfigured = opts
        return () => { autoConfigured = 'disposed' }
      },
    },
    configEditor: {
      async edit(_entry, fn) {
        if (failPersist) throw new Error('disk full')
        persistedConfig = fn({})
      },
    },
    sessionTitle: {
      get() { return { title: 'Notify Dev' } },
    },
    workspaceRegistry: {
      list() { return [{ id: 'ws-1', sessionIds: [...workspaceSessionIds] }] },
    },
  }
  const ctx = {
    fiber: { entry: { id: 'dsh-plugin-notify' } },
    logger: { warn() {} },
    sessions: { get(id) { return id === 'sess-1' ? fakeSession : undefined } },
    connection: {
      fetch: {
        register(def) {
          routes.set(def.path, def)
          return () => routes.delete(def.path)
        },
      },
    },
    webServer: {
      register(def) {
        webRoutes.set(def.path, def)
        return () => webRoutes.delete(def.path)
      },
    },
    get(key) { return services[key] },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
    },
    on(event, fn, opts) {
      const list = listeners.get(event) || []
      list.push(fn)
      listeners.set(event, list)
      listenerOpts.set(event, opts)
    },
  }

  apply(ctx, { volume: 55 })
  assert.deepEqual(autoConfigured, { auto: false })
  assert.equal(routes.has('/api/dsh-notify/config'), true)
  assert.equal(routes.has('/api/dsh-notify/state'), true)
  assert.equal(routes.has('/api/dsh-notify/test'), true)
  assert.equal(routes.has('/api/dsh-notify/dismiss-all'), true)
  assert.equal(routes.has('/api/dsh-notify/events'), false)
  const eventsRoute = webRoutes.get('/dsh-notify/events')
  assert.equal(eventsRoute?.kind, 'exact')
  assert.equal(eventsRoute?.auth, 'required')
  const ownerPeer = { principal: { kind: 'owner' } }
  const forbiddenRes = await eventsRoute.resource(new Request('http://localhost/dsh-notify/events'), { principal: { kind: 'guest' } })
  assert.equal(forbiddenRes.status, 403)
  const headRes = await eventsRoute.resource(new Request('http://localhost/dsh-notify/events', { method: 'HEAD' }), ownerPeer)
  assert.equal(headRes.status, 200)

  // Waterfall listeners MUST register with { prepend: true } so they run before dsh-api-remotes
  assert.equal(listenerOpts.get('approval/request')?.prepend, true)
  assert.equal(listenerOpts.get('user-questions/request')?.prepend, true)

  // GET config
  const baseUrl = 'http://' + 'localhost'
  const getRes = await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config'))
  const getBody = await getRes.json()
  assert.equal(getBody.config.volume, 55)
  assert.equal(getBody.config.persistent, true)

  // POST config persists via configEditor
  const postRes = await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config', {
    method: 'POST',
    body: JSON.stringify({ volume: 75, persistent: false }),
  }))
  const postBody = await postRes.json()
  assert.equal(postBody.ok, true)
  assert.equal(persistedConfig.volume, 75)
  assert.equal(persistedConfig.persistent, false)

  // Failed config persistence must NOT mutate in-memory config
  failPersist = true
  const failRes = await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config', {
    method: 'POST',
    body: JSON.stringify({ volume: 10 }),
  }))
  assert.equal(failRes.status, 500)
  const afterFail = await (await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config'))).json()
  assert.equal(afterFail.config.volume, 75)
  failPersist = false

  // Open two SSE clients to verify sound deduplication and event delivery
  const sse1 = await eventsRoute.resource(new Request(baseUrl + '/dsh-notify/events?clientId=c1'), ownerPeer)
  const sse2 = await eventsRoute.resource(new Request(baseUrl + '/dsh-notify/events?clientId=c2'), ownerPeer)
  const r1 = sse1.body.getReader()
  const r2 = sse2.body.getReader()
  const dec = new TextDecoder()
  async function readNextData(reader) {
    const { value } = await reader.read()
    const line = dec.decode(value).split('\n').find((l) => l.startsWith('data: '))
    return JSON.parse(line.slice(6))
  }
  assert.equal((await readNextData(r1)).type, 'init')
  assert.equal((await readNextData(r2)).type, 'init')

  // Test error notification endpoint & single-client playSound
  const testErrRes = await routes.get('/api/dsh-notify/test').fetch(new Request(baseUrl + '/api/dsh-notify/test', {
    method: 'POST',
    body: JSON.stringify({ kind: 'error' }),
  }))
  assert.equal((await testErrRes.json()).ok, true)
  const ev1 = await readNextData(r1)
  const ev2 = await readNextData(r2)
  assert.equal(ev1.type, 'notify')
  assert.equal(ev1.notification.kind, 'error')
  assert.notEqual(ev1.notification.playSound, ev2.notification.playSound)

  // Waterfall listeners must always delegate to next()
  const approvalHandler = listeners.get('approval/request')[0]
  const approvalRes = await approvalHandler({ agent: { id: 'sess-1' }, toolName: 'pwsh', reason: 'Run tests' }, async () => 'allowed-once')
  assert.equal(approvalRes, 'allowed-once')
  assert.equal((await readNextData(r1)).type, 'notify')
  assert.equal((await readNextData(r1)).type, 'dismiss')
  await readNextData(r2)
  await readNextData(r2)

  // ASK_TIMED_OUT keeps continued question notification alive until user-question-reply arrives
  const qHandler = listeners.get('user-questions/request')[0]
  const timedErr = Object.assign(new Error('timed out'), { code: 'ASK_TIMED_OUT' })
  await assert.rejects(
    () => qHandler({ agent: { id: 'sess-1' }, wait: { callId: 'call-q1', timed: true }, questions: [{ id: 'q1', question: 'Continue?' }] }, async () => { throw timedErr }),
    (e) => e.code === 'ASK_TIMED_OUT',
  )
  const qNotify = await readNextData(r1)
  assert.equal(qNotify.type, 'notify')
  assert.equal(qNotify.notification.kind, 'question')
  await readNextData(r2)

  // Sending user-question-reply dismisses the continued question notification
  const sessionEventHandler = listeners.get('session/event')[0]
  sessionEventHandler(fakeSession, { type: 'user/message', data: { source: { kind: 'user-question-reply', callId: 'call-q1' } } })
  const qDismiss = await readNextData(r1)
  assert.equal(qDismiss.type, 'dismiss')
  await readNextData(r2)

  // Suppressed foreground session must NOT call snapshotEvents()
  await routes.get('/api/dsh-notify/state').fetch(new Request(baseUrl + '/api/dsh-notify/state', {
    method: 'POST',
    body: JSON.stringify({ clientId: 'c1', activeSessionId: 'sess-1', activePanelId: null, visible: true, focused: true, settingsOpen: false }),
  }))
  const statusHandler = listeners.get('agent/status')[0]
  snapshotCalls = 0
  statusHandler({ agent: { id: 'sess-1' }, status: 'running' })
  sessionEventHandler(fakeSession, { type: 'turn/end', seq: 10, data: { turn: 1, reason: { kind: 'completed' } } })
  statusHandler({ agent: { id: 'sess-1' }, status: 'idle' })
  assert.equal(snapshotCalls, 0)

  // Ungrouped local session is suppressed when muteUngrouped is enabled
  await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config', {
    method: 'POST',
    body: JSON.stringify({ muteUngrouped: true, muteForegroundSession: false }),
  }))
  await readNextData(r1)
  await readNextData(r2)
  workspaceSessionIds.delete('sess-1')
  snapshotCalls = 0
  statusHandler({ agent: { id: 'sess-1' }, status: 'running' })
  sessionEventHandler(fakeSession, { type: 'turn/end', seq: 11, data: { turn: 2, reason: { kind: 'completed' } } })
  statusHandler({ agent: { id: 'sess-1' }, status: 'idle' })
  assert.equal(snapshotCalls, 0)
  // Re-attaching sess-1 to a workspace allows notifications again
  workspaceSessionIds.add('sess-1')
  statusHandler({ agent: { id: 'sess-1' }, status: 'running' })
  sessionEventHandler(fakeSession, { type: 'turn/end', seq: 12, data: { turn: 3, reason: { kind: 'completed' } } })
  statusHandler({ agent: { id: 'sess-1' }, status: 'idle' })
  assert.equal(snapshotCalls, 1)
  const groupedNotify = await readNextData(r1)
  assert.equal(groupedNotify.type, 'notify')
  assert.equal(groupedNotify.notification.kind, 'completed')
  await readNextData(r2)

  // Entering a session with an active notification automatically dismisses it (once)
  await routes.get('/api/dsh-notify/state').fetch(new Request(baseUrl + '/api/dsh-notify/state', {
    method: 'POST',
    body: JSON.stringify({ clientId: 'c1', activeSessionId: 'sess-1', activePanelId: 'plugins', visible: true, focused: true, settingsOpen: false }),
  }))
  await routes.get('/api/dsh-notify/state').fetch(new Request(baseUrl + '/api/dsh-notify/state', {
    method: 'POST',
    body: JSON.stringify({ clientId: 'c1', activeSessionId: 'sess-1', activePanelId: null, visible: true, focused: true, settingsOpen: true }),
  }))
  await routes.get('/api/dsh-notify/state').fetch(new Request(baseUrl + '/api/dsh-notify/state', {
    method: 'POST',
    body: JSON.stringify({ clientId: 'c1', activeSessionId: 'sess-1', activePanelId: null, visible: true, focused: false, settingsOpen: false }),
  }))
  // Now user actively views sess-1 -> dismiss broadcasts to both clients
  await routes.get('/api/dsh-notify/state').fetch(new Request(baseUrl + '/api/dsh-notify/state', {
    method: 'POST',
    body: JSON.stringify({ clientId: 'c1', activeSessionId: 'sess-1', activePanelId: null, visible: true, focused: true, settingsOpen: false }),
  }))
  const enterDismiss1 = await readNextData(r1)
  const enterDismiss2 = await readNextData(r2)
  assert.equal(enterDismiss1.type, 'dismiss')
  assert.equal(enterDismiss1.sessionId, 'sess-1')
  assert.equal(enterDismiss2.type, 'dismiss')
  assert.equal(enterDismiss2.sessionId, 'sess-1')

  await r1.cancel()
  await r2.cancel()
  for (const fn of cleanups) fn()
  assert.equal(autoConfigured, 'disposed')
  assert.equal(routes.size, 0)
  assert.equal(webRoutes.size, 0)
})

await runTest('macOS overlay: non-darwin, terminal-notifier, osascript fallback, error fallback, dispose', () => {
  // Non-macOS platform is disabled
  const nonMac = createMacOverlay({ platform: 'linux' })
  assert.equal(nonMac.supported, false)
  assert.equal(nonMac.show({ id: '1', title: 'T', body: 'B' }), false)

  // Helper to create fake spawned ChildProcess
  function makeFakeProc() {
    const proc = new EventEmitter()
    proc.stdout = new EventEmitter()
    proc.stdout.setEncoding = () => {}
    proc.stderr = new EventEmitter()
    proc.stderr.setEncoding = () => {}
    proc.killed = false
    proc.kill = () => { proc.killed = true }
    return proc
  }

  // terminal-notifier path: show, leading-dash escape, click/dismiss stdout, dismiss/dismissAll
  const spawnCalls = []
  const execCalls = []
  const clicked = []
  const dismissed = []
  const macTn = createMacOverlay({
    platform: 'darwin',
    whichTerminalNotifier: () => '/opt/homebrew/bin/terminal-notifier',
    onClick: (sid) => clicked.push(sid),
    onDismiss: (sid) => dismissed.push(sid),
    spawnImpl(bin, args) {
      const proc = makeFakeProc()
      spawnCalls.push({ bin, args, proc })
      return proc
    },
    execFileImpl(bin, args, _opts, cb) {
      execCalls.push({ bin, args })
      cb(null, '', '')
      return makeFakeProc()
    },
  })
  assert.equal(macTn.supported, true)
  assert.equal(macTn.show({
    id: 'n1',
    sessionId: 'sess-mac',
    badge: '任务完成',
    title: '-Leading Dash',
    body: 'Line1\nLine2',
  }), true)
  assert.equal(spawnCalls.length, 1)
  assert.equal(spawnCalls[0].bin, '/opt/homebrew/bin/terminal-notifier')
  assert.ok(spawnCalls[0].args.includes('\\-Leading Dash'))
  assert.ok(spawnCalls[0].args.includes('dsh-notify:sess-mac'))
  assert.ok(!spawnCalls[0].args.includes('-sound'))
  spawnCalls[0].proc.stdout.emit('data', '@CONTENTCLICKED\n')
  spawnCalls[0].proc.emit('close', 0)
  assert.deepEqual(clicked, ['sess-mac'])

  assert.equal(macTn.dismiss('sess-mac'), true)
  assert.equal(macTn.dismissAll(), true)
  assert.deepEqual(execCalls[0].args, ['-remove', 'dsh-notify:sess-mac'])
  assert.deepEqual(execCalls[1].args, ['-remove', 'ALL'])

  // osascript fallback when terminal-notifier is unavailable + failure fallback
  const osaCalls = []
  const fallbacks = []
  const macOsa = createMacOverlay({
    platform: 'darwin',
    whichTerminalNotifier: () => null,
    onFallback: (list) => fallbacks.push(...list),
    logger: { warn() {} },
    spawnImpl(bin, args) {
      const proc = makeFakeProc()
      osaCalls.push({ bin, args, proc })
      return proc
    },
  })
  assert.equal(macOsa.supported, true)
  const n2 = { id: 'n2', sessionId: 's2', badge: 'Completed', title: 'Say "hi"', body: 'Done\nnow' }
  assert.equal(macOsa.show(n2), true)
  assert.equal(osaCalls[0].bin, '/usr/bin/osascript')
  assert.equal(osaCalls[0].args[2], '--')
  assert.equal(osaCalls[0].args[3], 'Done now')
  assert.equal(osaCalls[0].args[4], 'Say "hi"')
  assert.equal(osaCalls[0].args[5], 'Completed')
  assert.equal(macOsa.dismiss('s2'), false)
  assert.equal(macOsa.dismissAll(), false)

  // Non-zero exit triggers web fallback and disables native overlay
  osaCalls[0].proc.stderr.emit('data', 'No user interaction allowed')
  osaCalls[0].proc.emit('close', 1)
  assert.equal(macOsa.supported, false)
  assert.equal(fallbacks.length, 1)
  assert.equal(fallbacks[0].id, 'n2')

  // dispose kills active processes and blocks future show
  const dispCalls = []
  const macDisp = createMacOverlay({
    platform: 'darwin',
    whichTerminalNotifier: () => null,
    spawnImpl(bin, args) {
      const proc = makeFakeProc()
      dispCalls.push(proc)
      return proc
    },
  })
  macDisp.show({ id: 'n3', title: 'T', body: 'B' })
  macDisp.dispose()
  assert.equal(dispCalls[0].killed, true)
  assert.equal(macDisp.supported, false)
  assert.equal(macDisp.show({ id: 'n4', title: 'T', body: 'B' }), false)
})

await runTest('ds-harness-remote local forwarding route: mode guard, dedupe, local-session guard, dismiss', async () => {
  const routes = new Map()
  const webRoutes = new Map()
  const cleanups = []
  let remoteMode = false
  const localSession = { id: 'local-1', header: {} }
  const services = {
    dshRemoteClient: {
      status() {
        return remoteMode
          ? { mode: 'remote', target: { deviceId: 'dev-1', name: 'GPU-Box' } }
          : { mode: 'local' }
      },
    },
  }
  const ctx = {
    fiber: { entry: { id: 'dsh-plugin-notify' } },
    logger: { warn() {} },
    sessions: { get(id) { return id === 'local-1' ? localSession : undefined } },
    connection: {
      fetch: {
        register(def) {
          routes.set(def.path, def)
          return () => routes.delete(def.path)
        },
      },
    },
    webServer: {
      register(def) {
        webRoutes.set(def.path, def)
        return () => webRoutes.delete(def.path)
      },
    },
    get(key) { return services[key] },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
    },
    on() {},
  }

  apply(ctx, { volume: 50 })
  const baseUrl = 'http://' + 'localhost'

  // Local mode: capabilities.remoteMode is false and /remote-event is ignored
  const localCfg = await (await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config'))).json()
  assert.equal(localCfg.capabilities.remoteMode, false)
  const ignoredLocal = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({ action: 'notify', kind: 'completed', sessionId: 'rem-1', title: 'Remote Task' }),
  }))).json()
  assert.equal(ignoredLocal.ignored, 'local-mode')

  // Switch to remote mode
  remoteMode = true
  const remoteCfg = await (await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config'))).json()
  assert.equal(remoteCfg.capabilities.remoteMode, true)
  assert.equal(remoteCfg.capabilities.remoteHostName, 'GPU-Box')

  // Also supports dsHarnessRemoteClient on ctx.root (ds-harness-remote >= 0.6.x)
  delete services.dshRemoteClient
  ctx.root = {
    get(key) {
      return key === 'dsHarnessRemoteClient'
        ? { status: () => ({ mode: 'remote', target: { deviceId: 'dev-2', name: 'Remote-Mac' } }) }
        : undefined
    },
  }
  const v6Cfg = await (await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config'))).json()
  assert.equal(v6Cfg.capabilities.remoteMode, true)
  assert.equal(v6Cfg.capabilities.remoteHostName, 'Remote-Mac')

  // Open SSE client to observe forwarded notifications
  const sse = await webRoutes.get('/dsh-notify/events').resource(
    new Request(baseUrl + '/dsh-notify/events?clientId=rc1'),
    { principal: { kind: 'owner' } },
  )
  const reader = sse.body.getReader()
  const dec = new TextDecoder()
  async function readNext() {
    const { value } = await reader.read()
    const line = dec.decode(value).split('\n').find((l) => l.startsWith('data: '))
    return JSON.parse(line.slice(6))
  }
  const initEv = await readNext()
  assert.equal(initEv.capabilities.remoteMode, true)

  // Forwarded remote approval notification
  const notifyRes = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({
      action: 'notify',
      eventKey: 'interaction:rem-1:k1',
      kind: 'approval',
      sessionId: 'rem-1',
      title: 'Remote Build',
      body: '[bash] Run deploy',
      isSubagent: false,
    }),
  }))).json()
  assert.equal(notifyRes.ok, true)
  assert.equal(notifyRes.notified, true)
  const pushed = await readNext()
  assert.equal(pushed.type, 'notify')
  assert.equal(pushed.notification.kind, 'approval')
  assert.equal(pushed.notification.sessionId, 'rem-1')
  assert.equal(pushed.notification.title, 'Remote Build')

  // Duplicate eventKey within TTL is deduped
  const dupRes = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({
      action: 'notify',
      eventKey: 'interaction:rem-1:k1',
      kind: 'approval',
      sessionId: 'rem-1',
    }),
  }))).json()
  assert.equal(dupRes.deduped, true)

  // Local session id is ignored even in remote mode
  const localSessRes = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({ action: 'notify', eventKey: 'local-dup', kind: 'completed', sessionId: 'local-1' }),
  }))).json()
  assert.equal(localSessRes.ignored, 'local-session')

  // Subagent remote session is suppressed by default muteSubagent
  const subRes = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({ action: 'notify', eventKey: 'sub-1', kind: 'completed', sessionId: 'rem-sub', isSubagent: true }),
  }))).json()
  assert.equal(subRes.notified, false)

  // Ungrouped remote session is allowed when muteUngrouped is false (default), suppressed when enabled
  const ungAllowed = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({ action: 'notify', eventKey: 'ung-1', kind: 'completed', sessionId: 'rem-ung', isUngrouped: true }),
  }))).json()
  assert.equal(ungAllowed.notified, true)
  await readNext()

  // Completed remote session with markdown body summarizes cleanly
  const compSummaryRes = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({
      action: 'notify',
      eventKey: 'comp-sum-1',
      kind: 'completed',
      sessionId: 'rem-sum',
      title: 'Remote Summary',
      body: '**Done**: updated `foo_bar` successfully.',
    }),
  }))).json()
  assert.equal(compSummaryRes.notified, true)
  const compSummaryEv = await readNext()
  assert.equal(compSummaryEv.notification.body, 'Done: updated foo_bar successfully.')

  // Enable muteUngrouped and verify ungrouped remote session is suppressed
  services.configEditor = { async edit(_e, fn) { fn({}) } }
  await routes.get('/api/dsh-notify/config').fetch(new Request(baseUrl + '/api/dsh-notify/config', {
    method: 'POST',
    body: JSON.stringify({ muteUngrouped: true }),
  }))
  await readNext()
  const ungSuppressed = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({ action: 'notify', eventKey: 'ung-2', kind: 'completed', sessionId: 'rem-ung', isUngrouped: true }),
  }))).json()
  assert.equal(ungSuppressed.notified, false)

  // Dismiss forwards dismiss event
  const disRes = await (await routes.get('/api/dsh-notify/remote-event').fetch(new Request(baseUrl + '/api/dsh-notify/remote-event', {
    method: 'POST',
    body: JSON.stringify({ action: 'dismiss', eventKey: 'dismiss:rem-1:k1', sessionId: 'rem-1' }),
  }))).json()
  assert.equal(disRes.ok, true)
  const disEv = await readNext()
  assert.equal(disEv.type, 'dismiss')
  assert.equal(disEv.sessionId, 'rem-1')

  await reader.cancel()
  for (const fn of cleanups) fn()
})

await runTest('manifest, locales, and icon.svg validation', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg['name'], '@dawn2766/dsh-plugin-notify')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  const zh = JSON.parse(readFileSync(join(ROOT, 'locale/zh.json'), 'utf8'))
  const en = JSON.parse(readFileSync(join(ROOT, 'locale/en.json'), 'utf8'))
  assert.ok(zh.meta.title && zh.meta.description)
  assert.ok(en.meta.title && en.meta.description)
  assert.equal(zh.meta.detail, 'docs/DETAIL.zh.md')
  assert.equal(en.meta.detail, 'docs/DETAIL.md')
  assert.ok(readFileSync(join(ROOT, zh.meta.detail), 'utf8').length > 0)
  assert.ok(readFileSync(join(ROOT, en.meta.detail), 'utf8').length > 0)
  const svg = readFileSync(join(ROOT, 'icon.svg'), 'utf8')
  assert.ok(svg.includes('viewBox="0 0 36 36"'))
  assert.ok(!svg.includes('<script') && !svg.includes('<style') && !svg.includes('<text'))
})

await runTest('client foreground state: event-driven (no polling), bounded retry, focusin, connection/reset, SSE reconnect', async () => {
  let loaded = null
  const timeouts = new Map()
  const intervals = new Map()
  let nextTimerId = 1
  const eventSources = []
  const statePosts = []
  const stateFetchOpts = []
  let failNextStatePost = true
  let focused = true

  class FakeEventSource {
    static CLOSED = 2
    constructor(url) {
      this.url = url
      this.readyState = 0
      this.closed = false
      this._listeners = new Map()
      eventSources.push(this)
    }
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || []
      list.push(fn)
      this._listeners.set(type, list)
    }
    emit(type) {
      if (type === 'open') this.readyState = 1
      for (const fn of this._listeners.get(type) || []) fn()
    }
    emitMessage(payload) {
      if (typeof this.onmessage === 'function') this.onmessage({ data: JSON.stringify(payload) })
    }
    close() {
      this.closed = true
      this.readyState = FakeEventSource.CLOSED
    }
  }

  const winListeners = new Map()
  const docListeners = new Map()
  const ctxListeners = new Map()
  const fakeWindow = {
    __ModuleLoader__: { load(mod) { loaded = mod } },
    addEventListener(type, fn) { winListeners.set(type, fn) },
    removeEventListener(type) { winListeners.delete(type) },
    setTimeout(fn, delay) {
      const id = nextTimerId++
      timeouts.set(id, { fn, delay })
      return id
    },
    clearTimeout(id) { timeouts.delete(id) },
    setInterval(fn, delay) {
      const id = nextTimerId++
      intervals.set(id, { fn, delay })
      return id
    },
    clearInterval(id) { intervals.delete(id) },
  }
  const fakeDocument = {
    visibilityState: 'visible',
    hasFocus: () => focused,
    head: { appendChild() {} },
    body: { hasAttribute: () => false },
    createElement: () => ({ setAttribute() {}, remove() {}, textContent: '' }),
    querySelector: () => null,
    addEventListener(type, fn) { docListeners.set(type, fn) },
    removeEventListener(type) { docListeners.delete(type) },
  }
  const fakeFetch = async (url, opts) => {
    if (url === '/api/dsh-notify/state') {
      statePosts.push(JSON.parse(opts.body))
      stateFetchOpts.push(opts)
      if (failNextStatePost) {
        failNextStatePost = false
        return { ok: false, status: 503, text: async () => '' }
      }
      return { ok: true, status: 200, text: async () => '{"ok":true}' }
    }
    if (url === '/api/dsh-notify/remote-event') {
      remoteEvents.push(JSON.parse(opts.body))
      return { ok: true, status: 200, text: async () => '{"ok":true}' }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ config: DEFAULT_CONFIG }) }
  }

  const code = readFileSync(join(ROOT, 'client.js'), 'utf8')
  vm.runInNewContext(code, {
    window: fakeWindow,
    document: fakeDocument,
    fetch: fakeFetch,
    EventSource: FakeEventSource,
    crypto: { randomUUID: () => 'test-client-1' },
  })
  assert.ok(loaded && typeof loaded.factory === 'function')
  const plugin = loaded.factory((dep) => {
    if (dep === 'react') return { createElement: () => null, useEffect() {}, useRef() {}, useState() {} }
    return {}
  })
  assert.ok(plugin.inject.includes('uiSession.sessionStatus'))

  const cleanups = []
  const remoteEvents = []
  const statusListeners = new Set()
  let statusMap = new Map()
  const workspacesService = {
    list: { getSnapshot: () => ({ phase: 'ready', items: [{ id: 'ws-1', sessionIds: ['s1'] }] }) },
  }
  const injectedSet = new Set(plugin.inject)
  const baseCtx = {
    locale: { register: () => () => {}, bind: () => (k) => k, getSnapshot: () => ({ active: 'zh' }) },
    sessions: {
      list: {
        getSnapshot: () => ({
          byId: {
            s1: { id: 's1', title: 'Main', retainedBy: { mainView: 1 } },
            s2: { id: 's2', title: 'Forked', parentId: 's1' },
          },
        }),
        subscribe: () => () => {},
      },
      binding(id) {
        if (id !== 's2') return undefined
        return {
          eventSource: {
            getSnapshot: () => ({
              entries: [
                { event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Remote task finished cleanly.' }] } } } },
              ],
            }),
          },
        }
      },
    },
    layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel() {} },
    slots: { inject() {}, register() { return () => {} } },
    uiWorkspace: { openSession() {} },
    uiSession: {
      sessionStatus: {
        getSnapshot: () => statusMap,
        subscribe: (fn) => {
          statusListeners.add(fn)
          return () => statusListeners.delete(fn)
        },
      },
    },
    remote: { $on: () => () => {} },
    get: (name) => (name === 'workspaces' ? workspacesService : null),
    on(event, fn) {
      const list = ctxListeners.get(event) || []
      list.push(fn)
      ctxListeners.set(event, list)
      return () => {
        const cur = ctxListeners.get(event)
        if (cur) ctxListeners.set(event, cur.filter((f) => f !== fn))
      }
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
    },
  }
  const serviceKeys = new Set(['slots', 'locale', 'layout', 'sessions', 'uiWorkspace', 'uiSession', 'remote', 'workspaces', 'theme'])
  const fakeCtx = new Proxy(baseCtx, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && serviceKeys.has(prop) && !injectedSet.has(prop)) {
        throw new Error(`cannot get property "${prop}" without inject`)
      }
      return Reflect.get(target, prop, receiver)
    },
  })

  plugin.apply(fakeCtx)
  await Promise.resolve()
  await Promise.resolve()

  // 0. No client-side setInterval polling and no keepalive flag on /state POST
  assert.equal(intervals.size, 0)
  assert.equal(statePosts.length, 1)
  assert.equal(stateFetchOpts[0].keepalive, undefined)

  // 1. Failed initial /state POST (503) schedules a 2000ms bounded retry automatically
  const retryTimers = [...timeouts.entries()].filter(([, t]) => t.delay === 2000)
  assert.equal(retryTimers.length, 1)
  timeouts.delete(retryTimers[0][0])
  retryTimers[0][1].fn()
  await Promise.resolve()
  assert.equal(statePosts.length, 2)
  assert.equal(statePosts[1].activeSessionId, 's1')

  // 2. focusin syncs focused=true when focus changed without window.focus
  focused = false
  winListeners.get('blur')()
  const blurTimer = [...timeouts.entries()].find(([, t]) => t.delay === 80)
  timeouts.delete(blurTimer[0])
  blurTimer[1].fn()
  await Promise.resolve()
  assert.equal(statePosts[2].focused, false)

  focused = true
  docListeners.get('focusin')()
  const focusInTimer = [...timeouts.entries()].find(([, t]) => t.delay === 80)
  timeouts.delete(focusInTimer[0])
  focusInTimer[1].fn()
  await Promise.resolve()
  assert.equal(statePosts[3].focused, true)

  // 3. SSE transitions to CLOSED on non-200 -> reconnects with backoff and re-syncs state on open
  assert.equal(eventSources.length, 1)
  assert.ok(eventSources[0].url.startsWith('/dsh-notify/events?clientId='))
  eventSources[0].readyState = FakeEventSource.CLOSED
  eventSources[0].onerror()
  const reconn1 = [...timeouts.entries()].filter(([, t]) => t.delay === 1000)
  assert.equal(reconn1.length, 1)
  timeouts.delete(reconn1[0][0])
  reconn1[0][1].fn()
  assert.equal(eventSources.length, 2)

  // 4. connection/reset force-syncs state and reconnects closed SSE immediately
  eventSources[1].readyState = FakeEventSource.CLOSED
  for (const fn of ctxListeners.get('connection/reset') || []) fn()
  await Promise.resolve()
  assert.equal(eventSources.length, 3)
  assert.equal(statePosts.length, 5)

  // On open, retryDelay resets and state is force-posted
  eventSources[2].emit('open')
  await Promise.resolve()
  assert.equal(statePosts.length, 6)

  // 5. Remote mode bridge reads workspaces via ctx.get (not uninjected ctx.workspaces) and preserves forked session
  statusMap = new Map([['s2', { running: true }]])
  eventSources[2].emitMessage({ type: 'init', config: DEFAULT_CONFIG, capabilities: { remoteMode: true } })
  statusMap = new Map([['s2', { running: false }]])
  for (const fn of statusListeners) fn()
  await Promise.resolve()
  assert.equal(remoteEvents.length, 1)
  assert.equal(remoteEvents[0].sessionId, 's2')
  assert.equal(remoteEvents[0].kind, 'completed')
  assert.equal(remoteEvents[0].body, 'Remote task finished cleanly.')
  assert.equal(remoteEvents[0].isSubagent, false)
  assert.equal(remoteEvents[0].isUngrouped, false)

  // 6. Remote mode bridge emits error when completionFailed is true
  statusMap = new Map([['s2', { running: true }]])
  for (const fn of statusListeners) fn()
  statusMap = new Map([['s2', { running: false, completionFailed: true }]])
  for (const fn of statusListeners) fn()
  await Promise.resolve()
  assert.equal(remoteEvents.length, 2)
  assert.equal(remoteEvents[1].sessionId, 's2')
  assert.equal(remoteEvents[1].kind, 'error')

  for (const fn of cleanups) fn()
  assert.equal(timeouts.size, 0)
  assert.equal(eventSources[2].closed, true)
})

console.log('ALL TESTS PASSED')
