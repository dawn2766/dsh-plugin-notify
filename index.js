import { randomUUID } from 'node:crypto'
import {
  CLIENT_STATE_TTL_MS,
  normalizeConfig,
  isSubagentSession,
  isUngroupedSession,
  isViewingSession,
  shouldSuppressNotification,
  pickClientContext,
} from './lib/config.js'
import {
  truncateText,
  summarizeAssistantText,
  formatTurnEndError,
  formatAgentError,
} from './lib/summary.js'
import { createWinOverlay } from './lib/win-overlay.js'
import { createMacOverlay } from './lib/macos-overlay.js'

export const inject = ['connection', 'webServer', 'sessions', 'agents']

const VALID_TEST_KINDS = new Set(['completed', 'approval', 'question', 'error'])

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
}

const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store, no-transform',
  connection: 'keep-alive',
  'x-content-type-options': 'nosniff',
}

const COPY = {
  zh: {
    untitled: '未命名会话',
    badges: {
      completed: '任务完成',
      approval: '等待审批',
      question: '需要回答',
      error: '异常结束',
    },
    completedFallback: '回复已生成，点击查看详情',
    approvalFallback: '工具执行需要你的确认',
    questionFallback: '智能体提出了需要你回答的问题',
    errorFallback: '会话执行过程中发生异常，点击查看详情',
    testTitle: '测试通知',
    testBody: {
      completed: '任务已完成，点击此通知可置顶并返回 DeepSeek Harness',
      approval: '需要审批：示例命令执行确认',
      question: '需要回答：请确认下一步处理方案',
      error: '异常结束：示例模型请求超时或执行失败',
    },
  },
  en: {
    untitled: 'Untitled session',
    badges: {
      completed: 'Completed',
      approval: 'Approval needed',
      question: 'Input needed',
      error: 'Error',
    },
    completedFallback: 'Response is ready. Click to view.',
    approvalFallback: 'Tool execution requires your approval.',
    questionFallback: 'The agent has a question for you.',
    errorFallback: 'Session ended with an error. Click to view.',
    testTitle: 'Test notification',
    testBody: {
      completed: 'Task finished. Click to focus DeepSeek Harness.',
      approval: 'Approval needed: sample command confirmation.',
      question: 'Input needed: please choose how to proceed.',
      error: 'Error: sample model request timeout or execution failure.',
    },
  },
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

function formatTime(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function extractLastAssistantSnippet(session, locale) {
  if (!session || typeof session.snapshotEvents !== 'function') return ''
  try {
    const events = session.snapshotEvents()
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const ev = events[i]
      if (ev?.type !== 'assistant/message') continue
      const blocks = ev.data?.message?.content
      if (!Array.isArray(blocks)) continue
      const text = blocks
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n\n')
      const snippet = summarizeAssistantText(text, locale, 88)
      if (snippet) return snippet
    }
  } catch {}
  return ''
}

function resolveDisplayReason(req, locale) {
  const dr = req?.displayReason
  if (dr && typeof dr === 'object') {
    if (locale === 'zh' && typeof dr.zh === 'string' && dr.zh.trim()) return dr.zh.trim()
    if (typeof dr[locale] === 'string' && dr[locale].trim()) return dr[locale].trim()
    if (typeof dr.en === 'string' && dr.en.trim()) return dr.en.trim()
  }
  if (typeof req?.reason === 'string' && req.reason.trim()) return req.reason.trim()
  return ''
}

export function apply(ctx, rawConfig = {}) {
  ctx.effect(() => ctx.get('settings')?.configure({ auto: false }), 'dsh-notify: disable auto settings page')

  let config = normalizeConfig(rawConfig)
  const clientStates = new Map()
  const sseClients = new Set()
  const prevAgentStatus = new Map()
  const lastTurnEnd = new Map()
  const notifiedTurnSeq = new Map()
  const lastNotifiedAt = new Map()
  const pendingContinuedQuestions = new Map()
  const pendingErrorTimers = new Map()
  const activeNotificationSessions = new Set()
  const recentRemoteEvents = new Map()
  const REMOTE_DEDUPE_TTL_MS = 4000
  const encoder = new TextEncoder()

  function clearErrorTimersForSession(sessionId) {
    const prefix = `${sessionId}:`
    for (const [key, timer] of pendingErrorTimers) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer)
        pendingErrorTimers.delete(key)
      }
    }
  }

  const overlayOptions = {
    logger: ctx.logger,
    onClick(sessionId) {
      if (sessionId) {
        pendingContinuedQuestions.delete(sessionId)
        activeNotificationSessions.delete(sessionId)
      }
      broadcast({ type: 'focus-session', sessionId: sessionId || '' })
    },
    onDismiss(sessionId) {
      if (!sessionId) return
      pendingContinuedQuestions.delete(sessionId)
      activeNotificationSessions.delete(sessionId)
      broadcast({ type: 'dismiss', sessionId })
    },
    onFallback(failedNotifications) {
      for (const n of failedNotifications) {
        broadcast({
          type: 'notify',
          notification: {
            ...n,
            volume: config.volume,
            useWebFallback: true,
            playSound: false,
          },
        })
      }
    },
  }
  const overlay = process.platform === 'darwin'
    ? createMacOverlay(overlayOptions)
    : createWinOverlay(overlayOptions)
  ctx.effect(() => () => {
    for (const timer of pendingErrorTimers.values()) clearTimeout(timer)
    pendingErrorTimers.clear()
    overlay.dispose()
    for (const client of [...sseClients]) client.close()
  }, 'dsh-notify: overlay and sse lifecycle')

  function getRemoteStatus() {
    try {
      const read = (target, name) => (typeof target?.get === 'function' ? target.get(name, false) : undefined)
      const root = ctx.root
      const client =
        read(ctx, 'dsHarnessRemoteClient') ||
        read(root, 'dsHarnessRemoteClient') ||
        read(ctx, 'dshRemoteClient') ||
        read(root, 'dshRemoteClient')
      const status = typeof client?.status === 'function' ? client.status() : null
      if (status && status.mode === 'remote') {
        const target = status.target
        const hostName = typeof target?.name === 'string' && target.name.trim()
          ? target.name.trim()
          : (typeof target?.deviceId === 'string' ? target.deviceId : '')
        return { remoteMode: true, remoteHostName: hostName }
      }
    } catch {}
    return { remoteMode: false, remoteHostName: '' }
  }

  function capabilities() {
    const remote = getRemoteStatus()
    return {
      nativeOverlay: overlay.supported,
      platform: process.platform,
      remoteMode: remote.remoteMode,
      remoteHostName: remote.remoteHostName,
    }
  }

  function isDuplicateRemoteEvent(key, now = Date.now()) {
    for (const [k, ts] of recentRemoteEvents) {
      if (now - ts > REMOTE_DEDUPE_TTL_MS) recentRemoteEvents.delete(k)
    }
    const prev = recentRemoteEvents.get(key)
    if (prev !== undefined && now - prev <= REMOTE_DEDUPE_TTL_MS) return true
    recentRemoteEvents.set(key, now)
    return false
  }

  function pruneClientStates(now = Date.now()) {
    for (const [id, state] of clientStates) {
      if (now - (state.updatedAt ?? 0) > CLIENT_STATE_TTL_MS) {
        clientStates.delete(id)
      }
    }
  }

  function broadcast(payload) {
    if (sseClients.size === 0) return
    const chunk = encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
    for (const client of sseClients) {
      client.send(chunk)
    }
  }

  function pickPrimarySoundClient() {
    let primary = null
    let bestTime = -1
    for (const client of sseClients) {
      const st = client.clientId ? clientStates.get(client.clientId) : null
      const t = st?.updatedAt ?? 0
      if (!primary || t > bestTime) {
        primary = client
        bestTime = t
      }
    }
    return primary
  }

  function broadcastNotification(notification) {
    if (sseClients.size === 0) return
    const primary = pickPrimarySoundClient()
    for (const client of sseClients) {
      const payload = {
        type: 'notify',
        notification: { ...notification, playSound: client === primary },
      }
      client.send(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
    }
  }

  function sessionTitleOf(session, locale) {
    const fallback = COPY[locale].untitled
    if (!session) return fallback
    try {
      const snap = ctx.get('sessionTitle')?.get(session)
      if (snap?.title && snap.title.trim()) return snap.title.trim()
    } catch {}
    return fallback
  }

  function isSessionUngrouped(sessionId, session) {
    return isUngroupedSession(sessionId, ctx.get('workspaceRegistry'), session, ctx.sessions)
  }

  function emitNotification({ kind, sessionId, title, body, getBody, force = false, isSubagent = false, isUngrouped = false }) {
    const now = Date.now()
    pruneClientStates(now)
    if (
      shouldSuppressNotification({
        config,
        isSubagent,
        isUngrouped,
        sessionId,
        clientStates,
        now,
        force,
      })
    ) {
      return false
    }

    const { theme, locale } = pickClientContext(clientStates, now)
    const dict = COPY[locale]
    const id = randomUUID()
    const timeText = formatTime(new Date(now))
    const badge = dict.badges[kind] ?? dict.badges.completed
    const resolvedBody = body || (typeof getBody === 'function' ? getBody(locale) : '')
    const finalTitle = truncateText(title || dict.untitled, 64)
    const finalBody = truncateText(resolvedBody || dict[`${kind}Fallback`] || dict.completedFallback, 110)

    const shownNative = overlay.show({
      id,
      sessionId: sessionId || '',
      kind,
      badge,
      title: finalTitle,
      body: finalBody,
      timeText,
      persistent: config.persistent,
      theme,
      locale,
      parentPid: process.ppid || 0,
    })

    broadcastNotification({
      id,
      sessionId: sessionId || '',
      kind,
      badge,
      title: finalTitle,
      body: finalBody,
      timeText,
      persistent: config.persistent,
      volume: config.volume,
      useWebFallback: !shownNative,
    })

    if (sessionId) {
      activeNotificationSessions.add(sessionId)
      lastNotifiedAt.set(sessionId, now)
    }
    return true
  }

  function dismissSessionNotification(sessionId) {
    if (!sessionId) return
    activeNotificationSessions.delete(sessionId)
    overlay.dismiss(sessionId)
    broadcast({ type: 'dismiss', sessionId })
  }

  // 1. Track turn endings and continued-question replies
  ctx.on('session/event', (session, event) => {
    if (!session || !event) return
    if (event.type === 'turn/end') {
      lastTurnEnd.set(session.id, {
        turn: event.data?.turn,
        reason: event.data?.reason ?? { kind: 'completed' },
        seq: event.seq,
        time: event.time,
      })
      return
    }
    if (event.type === 'user/message') {
      const pending = pendingContinuedQuestions.get(session.id)
      if (!pending) return
      const isQuestionReply = event.data?.source?.kind === 'user-question-reply'
      const callId = isQuestionReply ? event.data.source.callId : ''
      if (isQuestionReply && callId) {
        pending.delete(callId)
      } else {
        pending.clear()
      }
      if (pending.size === 0) {
        pendingContinuedQuestions.delete(session.id)
        dismissSessionNotification(session.id)
      }
    }
  })

  ctx.on('session/disposed', (session) => {
    if (!session) return
    prevAgentStatus.delete(session.id)
    lastTurnEnd.delete(session.id)
    notifiedTurnSeq.delete(session.id)
    lastNotifiedAt.delete(session.id)
    pendingContinuedQuestions.delete(session.id)
    clearErrorTimersForSession(session.id)
    dismissSessionNotification(session.id)
  })

  // 2. Agent running -> idle => completed or error notification
  ctx.on('agent/status', ({ agent, status }) => {
    const sessionId = agent?.id
    if (!sessionId) return
    const prev = prevAgentStatus.get(sessionId)
    prevAgentStatus.set(sessionId, status)
    if (status === 'running') {
      clearErrorTimersForSession(sessionId)
      pendingContinuedQuestions.delete(sessionId)
      return
    }
    if (prev !== 'running' || status !== 'idle') return

    const session = ctx.sessions.get(sessionId)
    if (!session) return
    const turnEnd = lastTurnEnd.get(sessionId)
    if (!turnEnd) return
    if (notifiedTurnSeq.get(sessionId) === turnEnd.seq) return
    notifiedTurnSeq.set(sessionId, turnEnd.seq)
    clearErrorTimersForSession(sessionId)

    const { locale } = pickClientContext(clientStates)
    const title = sessionTitleOf(session, locale)
    const isSubagent = isSubagentSession(session)
    const isUngrouped = isSessionUngrouped(sessionId, session)

    const errInfo = formatTurnEndError(turnEnd.reason, locale)
    if (errInfo.isError) {
      emitNotification({
        kind: 'error',
        sessionId,
        title,
        body: errInfo.message || COPY[locale].errorFallback,
        isSubagent,
        isUngrouped,
      })
      return
    }

    if (turnEnd.reason?.kind !== 'completed') return
    // Keep active continued-question toast visible instead of overwriting with completed
    if (pendingContinuedQuestions.has(sessionId)) return

    emitNotification({
      kind: 'completed',
      sessionId,
      title,
      getBody: (loc) => extractLastAssistantSnippet(session, loc),
      isSubagent,
      isUngrouped,
    })
  })

  // 2b. Fallback listener for agent/error when no turn/end is recorded
  ctx.on('agent/error', ({ agent, turn, error }) => {
    const sessionId = agent?.id
    if (!sessionId) return
    const key = `${sessionId}:${turn ?? 'none'}`
    if (pendingErrorTimers.has(key)) return
    const timer = setTimeout(() => {
      pendingErrorTimers.delete(key)
      if (prevAgentStatus.get(sessionId) === 'running') return
      const turnEnd = lastTurnEnd.get(sessionId)
      if (turnEnd && notifiedTurnSeq.get(sessionId) === turnEnd.seq && (turn === undefined || turnEnd.turn === turn)) {
        return
      }
      if (Date.now() - (lastNotifiedAt.get(sessionId) ?? 0) < 1000) return
      const session = ctx.sessions.get(sessionId)
      const { locale } = pickClientContext(clientStates)
      emitNotification({
        kind: 'error',
        sessionId,
        title: sessionTitleOf(session, locale),
        body: formatAgentError(error, locale) || COPY[locale].errorFallback,
        isSubagent: isSubagentSession(session),
        isUngrouped: isSessionUngrouped(sessionId, session),
      })
    }, 400)
    timer.unref?.()
    pendingErrorTimers.set(key, timer)
  })

  // 3. Approval requests (prepend so we observe before dsh-api-remotes short-circuits waterfall)
  ctx.on(
    'approval/request',
    async (req, next) => {
      const sessionId = req?.agent?.id
      const session = sessionId ? ctx.sessions.get(sessionId) : undefined
      const { locale } = pickClientContext(clientStates)
      const reason = resolveDisplayReason(req, locale)
      const toolPart = req?.toolName ? `[${req.toolName}] ` : ''
      const body = reason
        ? `${toolPart}${reason}`
        : toolPart
          ? `${toolPart}${COPY[locale].approvalFallback}`
          : COPY[locale].approvalFallback

      const notified = emitNotification({
        kind: 'approval',
        sessionId,
        title: sessionTitleOf(session, locale),
        body,
        isSubagent: isSubagentSession(session),
        isUngrouped: isSessionUngrouped(sessionId, session),
      })

      const onAbort = () => {
        if (notified && sessionId) dismissSessionNotification(sessionId)
      }
      req?.signal?.addEventListener?.('abort', onAbort, { once: true })
      try {
        return await next()
      } finally {
        req?.signal?.removeEventListener?.('abort', onAbort)
        if (notified && sessionId) dismissSessionNotification(sessionId)
      }
    },
    { prepend: true },
  )

  // 4. User questions (prepend so we observe before dsh-api-remotes; keep alive on ASK_TIMED_OUT / continued)
  ctx.on(
    'user-questions/request',
    async (request, next) => {
      const sessionId = request?.agent?.id
      const session = sessionId ? ctx.sessions.get(sessionId) : undefined
      const { locale } = pickClientContext(clientStates)
      const questions = Array.isArray(request?.questions) ? request.questions : []
      const isApprovalIntent = questions.some((q) => q?.intent?.kind === 'approval')
      const kind = isApprovalIntent ? 'approval' : 'question'
      const first = questions[0]
      const summary = [first?.header, first?.question].filter(Boolean).join(': ')
      const callId = request?.wait?.callId || ''

      const notified = emitNotification({
        kind,
        sessionId,
        title: sessionTitleOf(session, locale),
        body: summary || COPY[locale][`${kind}Fallback`],
        isSubagent: isSubagentSession(session),
        isUngrouped: isSessionUngrouped(sessionId, session),
      })

      let keepForContinued = false
      const onAbort = () => {
        if (request?.signal?.reason?.code === 'ASK_TIMED_OUT') {
          keepForContinued = true
          return
        }
        if (notified && sessionId) dismissSessionNotification(sessionId)
      }
      request?.signal?.addEventListener?.('abort', onAbort, { once: true })
      try {
        const result = await next()
        if (result && typeof result === 'object' && result.pending === true) {
          keepForContinued = true
        }
        return result
      } catch (err) {
        if (err?.code === 'ASK_TIMED_OUT' || request?.signal?.reason?.code === 'ASK_TIMED_OUT') {
          keepForContinued = true
        }
        throw err
      } finally {
        request?.signal?.removeEventListener?.('abort', onAbort)
        if (notified && sessionId) {
          if (keepForContinued) {
            let pending = pendingContinuedQuestions.get(sessionId)
            if (!pending) {
              pending = new Set()
              pendingContinuedQuestions.set(sessionId, pending)
            }
            pending.add(callId || '__pending__')
          } else {
            dismissSessionNotification(sessionId)
          }
        }
      }
    },
    { prepend: true },
  )

  // 5. Authenticated HTTP / SSE routes via ctx.connection.fetch
  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: '/api/dsh-notify/config',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method === 'GET') {
          return jsonResponse({ config, capabilities: capabilities() })
        }
        let patch
        try {
          patch = await request.json()
        } catch {
          return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400)
        }
        const nextConfig = normalizeConfig(patch, config)
        const entry = ctx.fiber.entry
        const editor = ctx.get('configEditor')
        if (!entry || !editor) {
          return jsonResponse({ ok: false, error: 'Configuration cannot be saved in this profile' }, 500)
        }
        try {
          await editor.edit(entry, (current) => ({ ...current, ...nextConfig }))
          config = nextConfig
          broadcast({ type: 'config', config })
          return jsonResponse({ ok: true, config, capabilities: capabilities() })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          return jsonResponse({ ok: false, error: message, config }, 500)
        }
      },
    }),
    'dsh-notify: route config',
  )

  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: '/api/dsh-notify/state',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        let body
        try {
          body = await request.json()
        } catch {
          return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400)
        }
        const clientId = typeof body?.clientId === 'string' && body.clientId.trim() ? body.clientId.trim() : ''
        if (!clientId) {
          return jsonResponse({ ok: false, error: 'clientId is required' }, 400)
        }
        const now = Date.now()
        const nextState = {
          activeSessionId: typeof body.activeSessionId === 'string' ? body.activeSessionId : null,
          activePanelId: typeof body.activePanelId === 'string' ? body.activePanelId : null,
          visible: Boolean(body.visible),
          focused: Boolean(body.focused),
          settingsOpen: Boolean(body.settingsOpen),
          theme: body.theme === 'light' ? 'light' : 'dark',
          locale: typeof body.locale === 'string' ? body.locale : 'zh',
          updatedAt: now,
        }
        clientStates.set(clientId, nextState)
        if (isViewingSession(nextState, nextState.activeSessionId, now) && activeNotificationSessions.has(nextState.activeSessionId)) {
          dismissSessionNotification(nextState.activeSessionId)
        }
        return jsonResponse({ ok: true })
      },
    }),
    'dsh-notify: route state',
  )

  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: '/api/dsh-notify/test',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        let body = {}
        try {
          body = await request.json()
        } catch {}
        const kind = VALID_TEST_KINDS.has(body?.kind) ? body.kind : 'completed'
        const { locale } = pickClientContext(clientStates)
        const dict = COPY[locale]
        emitNotification({
          kind,
          sessionId: '',
          title: dict.testTitle,
          body: dict.testBody[kind],
          force: true,
        })
        return jsonResponse({ ok: true })
      },
    }),
    'dsh-notify: route test',
  )

  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: '/api/dsh-notify/dismiss-all',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async () => {
        activeNotificationSessions.clear()
        overlay.dismissAll()
        broadcast({ type: 'dismiss', all: true })
        return jsonResponse({ ok: true })
      },
    }),
    'dsh-notify: route dismiss-all',
  )

  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: '/api/dsh-notify/remote-event',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (!getRemoteStatus().remoteMode) {
          return jsonResponse({ ok: true, ignored: 'local-mode' })
        }
        let body
        try {
          body = await request.json()
        } catch {
          return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400)
        }
        const action = body?.action === 'dismiss' ? 'dismiss' : 'notify'
        const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : ''
        if (sessionId && ctx.sessions.get(sessionId)) {
          return jsonResponse({ ok: true, ignored: 'local-session' })
        }
        const kind = VALID_TEST_KINDS.has(body?.kind) ? body.kind : 'completed'
        const rawKey = typeof body?.eventKey === 'string' && body.eventKey.trim()
          ? body.eventKey.trim()
          : `${sessionId}:${kind}:${typeof body?.body === 'string' ? body.body.slice(0, 64) : ''}`
        if (isDuplicateRemoteEvent(`${action}:${rawKey}`)) {
          return jsonResponse({ ok: true, deduped: true })
        }
        if (action === 'dismiss') {
          if (sessionId) dismissSessionNotification(sessionId)
          return jsonResponse({ ok: true })
        }
        const title = typeof body?.title === 'string' ? body.title.trim() : ''
        const message = typeof body?.body === 'string' ? body.body.trim() : ''
        const notified = emitNotification({
          kind,
          sessionId,
          title,
          body: kind === 'completed' ? '' : message,
          getBody: kind === 'completed' && message ? (loc) => summarizeAssistantText(message, loc, 88) : undefined,
          isSubagent: Boolean(body?.isSubagent),
          isUngrouped: Boolean(body?.isUngrouped),
        })
        return jsonResponse({ ok: true, notified })
      },
    }),
    'dsh-notify: route remote-event',
  )

  // Register SSE outside /api/* so the long-lived stream does not block Desktop update request draining
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: '/dsh-notify/events',
      auth: 'required',
      resource: async (request, peer) => {
        if (peer?.principal?.kind !== 'owner') {
          return new Response('forbidden', { status: 403 })
        }
        if (request.method === 'HEAD') {
          return new Response(null, { status: 200, headers: SSE_HEADERS })
        }
        const url = new URL(request.url)
        const clientId = url.searchParams.get('clientId') || ''
        let closed = false
        let heartbeat = null
        let clientRecord = null

        const stream = new ReadableStream({
          start(controller) {
            const removeClientStateIfIdle = () => {
              if (!clientId) return
              for (const other of sseClients) {
                if (other.clientId === clientId) return
              }
              clientStates.delete(clientId)
            }

            const cleanup = () => {
              if (closed) return
              closed = true
              if (heartbeat) clearInterval(heartbeat)
              if (clientRecord) sseClients.delete(clientRecord)
              removeClientStateIfIdle()
              try { controller.close() } catch {}
            }

            clientRecord = {
              clientId,
              send(chunk) {
                if (closed) return
                try {
                  controller.enqueue(chunk)
                } catch {
                  cleanup()
                }
              },
              close: cleanup,
            }
            sseClients.add(clientRecord)

            const initPayload = {
              type: 'init',
              config,
              capabilities: capabilities(),
            }
            clientRecord.send(encoder.encode(`data: ${JSON.stringify(initPayload)}\n\n`))

            heartbeat = setInterval(() => {
              if (clientId && clientStates.has(clientId)) {
                clientStates.get(clientId).updatedAt = Date.now()
              }
              clientRecord.send(encoder.encode(': ping\n\n'))
            }, 25_000)
            heartbeat.unref?.()

            request.signal?.addEventListener?.('abort', cleanup, { once: true })
          },
          cancel() {
            closed = true
            if (heartbeat) clearInterval(heartbeat)
            if (clientRecord) sseClients.delete(clientRecord)
            if (clientId) {
              let stillConnected = false
              for (const other of sseClients) {
                if (other.clientId === clientId) { stillConnected = true; break }
              }
              if (!stillConnected) clientStates.delete(clientId)
            }
          },
        })

        return new Response(stream, { status: 200, headers: SSE_HEADERS })
      },
    }),
    'dsh-notify: route events',
  )
}
