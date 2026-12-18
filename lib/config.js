export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  muteForegroundSession: true,
  muteSubagent: true,
  muteUngrouped: false,
  persistent: true,
  volume: 60,
})

export const CLIENT_STATE_TTL_MS = 60_000

function asBool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function clampVolume(value, fallback) {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.min(100, Math.round(num)))
}

/**
 * Merge raw/partial config with defaults and clamp invalid values.
 */
export function normalizeConfig(raw, base = DEFAULT_CONFIG) {
  const src = raw && typeof raw === 'object' ? raw : {}
  return {
    enabled: asBool(src.enabled, base.enabled),
    muteForegroundSession: asBool(src.muteForegroundSession, base.muteForegroundSession),
    muteSubagent: asBool(src.muteSubagent, base.muteSubagent),
    muteUngrouped: asBool(src.muteUngrouped, base.muteUngrouped),
    persistent: asBool(src.persistent, base.persistent),
    volume: src.volume === undefined ? base.volume : clampVolume(src.volume, base.volume),
  }
}

/**
 * Identify delegated subagent sessions from SessionHeader metadata.
 */
export function isSubagentSession(session) {
  const header = session?.header
  if (!header || typeof header !== 'object') return false
  if (header.origin === 'subagent') return true
  if (typeof header.delegationDepth === 'number' && header.delegationDepth > 0) return true
  return false
}

/**
 * Return true when a session does not belong to any registered workspace (Ungrouped).
 * Fails open (returns false) if workspaceRegistry is unavailable.
 */
export function isUngroupedSession(sessionId, workspaceRegistry, session, sessions) {
  if (!sessionId || !workspaceRegistry || typeof workspaceRegistry.list !== 'function') {
    return false
  }
  let workspaces
  try {
    workspaces = workspaceRegistry.list()
  } catch {
    return false
  }
  if (!Array.isArray(workspaces)) return false

  let rootId = sessionId
  let cur = session
  const seen = new Set([sessionId])
  while (cur?.header && typeof cur.header.parentSession === 'string' && cur.header.parentSession.length > 0) {
    const parentId = cur.header.parentSession
    if (seen.has(parentId)) break
    seen.add(parentId)
    rootId = parentId
    cur = sessions && typeof sessions.get === 'function' ? sessions.get(parentId) : null
  }

  for (const ws of workspaces) {
    const ids = ws?.sessionIds
    if (Array.isArray(ids) && (ids.includes(sessionId) || (rootId !== sessionId && ids.includes(rootId)))) {
      return false
    }
  }
  return true
}

function iterClientStates(clientStates) {
  if (!clientStates) return []
  if (clientStates instanceof Map) return clientStates.values()
  if (Array.isArray(clientStates)) return clientStates
  if (typeof clientStates === 'object') return Object.values(clientStates)
  return []
}

/**
 * Return true when a client is actively viewing the given session (visible, focused, no sidebar panel or settings modal).
 */
export function isViewingSession(state, sessionId, now = Date.now()) {
  if (!state || typeof state !== 'object' || !sessionId) return false
  if (typeof state.updatedAt === 'number' && now - state.updatedAt > CLIENT_STATE_TTL_MS) {
    return false
  }
  return (
    state.visible === true &&
    state.focused === true &&
    (state.activePanelId === null || state.activePanelId === undefined) &&
    state.settingsOpen !== true &&
    state.activeSessionId === sessionId
  )
}

/**
 * Return true when a notification should be suppressed by user settings or foreground focus.
 */
export function shouldSuppressNotification({
  config,
  isSubagent = false,
  isUngrouped = false,
  sessionId,
  clientStates,
  now = Date.now(),
  force = false,
}) {
  if (force) return false
  const cfg = normalizeConfig(config)
  if (!cfg.enabled) return true
  if (cfg.muteSubagent && isSubagent) return true
  if (cfg.muteUngrouped && isUngrouped) return true

  if (cfg.muteForegroundSession && sessionId) {
    for (const state of iterClientStates(clientStates)) {
      if (isViewingSession(state, sessionId, now)) return true
    }
  }

  return false
}

/**
 * Pick theme and locale from the most recently active client state.
 */
export function pickClientContext(clientStates, now = Date.now()) {
  let best = null
  for (const state of iterClientStates(clientStates)) {
    if (!state || typeof state !== 'object') continue
    if (typeof state.updatedAt === 'number' && now - state.updatedAt > CLIENT_STATE_TTL_MS) {
      continue
    }
    if (!best || (state.updatedAt ?? 0) > (best.updatedAt ?? 0)) {
      best = state
    }
  }
  const theme = best?.theme === 'light' ? 'light' : 'dark'
  const locale = typeof best?.locale === 'string' && best.locale.toLowerCase().startsWith('en') ? 'en' : 'zh'
  return { theme, locale }
}
