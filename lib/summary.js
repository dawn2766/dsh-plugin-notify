const SENTENCE_END_RE = /[。！？.!?]$/

function firstLine(text) {
  if (typeof text !== 'string') return ''
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (/^at\s+/.test(trimmed)) continue
    return trimmed
  }
  return ''
}

/**
 * Collapse whitespace and truncate cleanly near sentence or word boundaries.
 */
export function truncateText(text, maxLen = 88) {
  if (typeof text !== 'string') return ''
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  if (clean.length <= maxLen) return clean
  if (maxLen <= 1) return clean.slice(0, Math.max(0, maxLen))

  const slice = clean.slice(0, maxLen - 1)

  // Prefer a natural sentence ending in the second half
  const minSentence = Math.floor(maxLen * 0.55)
  for (let i = slice.length - 1; i >= minSentence; i -= 1) {
    const ch = slice[i]
    if ('。！？；'.includes(ch)) {
      return slice.slice(0, i + 1).trimEnd()
    }
    if ('.!?;'.includes(ch) && (i === slice.length - 1 || slice[i + 1] === ' ')) {
      return slice.slice(0, i + 1).trimEnd()
    }
  }

  // Otherwise prefer a word or clause boundary near the end
  const minWord = Math.floor(maxLen * 0.68)
  for (let i = slice.length - 1; i >= minWord; i -= 1) {
    const ch = slice[i]
    if (' ,，、:：'.includes(ch)) {
      const trimmed = slice.slice(0, i).trimEnd()
      if (trimmed.length >= minWord) {
        return SENTENCE_END_RE.test(trimmed) ? trimmed : `${trimmed}…`
      }
    }
  }

  return `${slice.trimEnd()}…`
}

function stripMarkdownLine(line) {
  let s = line.trim()
  if (!s) return ''
  // Skip horizontal rules and markdown table separator rows
  if (/^[-*_]{3,}$/.test(s)) return ''
  if (/^\|?[\s:-]+\|[\s|:-]*$/.test(s)) return ''

  // Images [url] -> alt, links [text](url) -> text
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')

  // Strip block prefixes: headings, blockquotes, list bullets, task checkboxes
  s = s.replace(/^(?:>\s*)+/, '')
  s = s.replace(/^#{1,6}\s+/, '')
  s = s.replace(/^(?:[-*+]|\d+[.)])\s+/, '')
  s = s.replace(/^\[[ xX]\]\s+/, '')

  // Flatten markdown table pipes
  if (s.includes('|')) {
    s = s.replace(/^\|+|\|+$/g, '').replace(/\s*\|\s*/g, ' · ')
  }

  // Strip inline code and emphasis markers
  s = s.replace(/`([^`]*)`/g, '$1')
  s = s.replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
  s = s.replace(/(?<!\w)_{1,3}([^_]+)_{1,3}(?!\w)/g, '$1')
  s = s.replace(/~~([^~]+)~~/g, '$1')

  return s.replace(/\s+/g, ' ').trim()
}

function isInformative(text) {
  if (!text) return false
  const meaningful = text.replace(/[\s\p{P}\p{S}]+/gu, '')
  return meaningful.length >= 2
}

/**
 * Clean Markdown/code blocks from an assistant response and extract a concise summary.
 */
export function summarizeAssistantText(rawText, locale = 'zh', maxLen = 88) {
  if (typeof rawText !== 'string') return ''
  const trimmed = rawText.trim()
  if (!trimmed) return ''

  const hasCodeFence = /```/.test(trimmed)
  // Remove closed and unclosed fenced code blocks
  const withoutCode = trimmed
    .replace(/```[^\n]*\n?[\s\S]*?```/g, '\n\n')
    .replace(/```[^\n]*\n?[\s\S]*$/g, '\n\n')

  const rawBlocks = withoutCode.split(/\r?\n\s*\r?\n/)
  const paragraphs = []
  for (const block of rawBlocks) {
    const lines = block
      .split(/\r?\n/)
      .map(stripMarkdownLine)
      .filter(Boolean)
    if (lines.length === 0) continue
    const joined = lines.join(' ').replace(/\s+/g, ' ').trim()
    if (isInformative(joined)) paragraphs.push(joined)
  }

  if (paragraphs.length === 0) {
    if (hasCodeFence) {
      return locale === 'en' ? 'Generated code snippet' : '已生成代码片段'
    }
    return ''
  }

  // Skip an ultra-short lead-in (e.g. "好的" / "Sure") when a substantive paragraph follows
  let startIdx = 0
  if (paragraphs.length > 1 && paragraphs[0].length <= 12) {
    startIdx = 1
  }

  let chosen = paragraphs[startIdx]
  if (chosen.length < 36 && startIdx + 1 < paragraphs.length) {
    chosen = `${chosen} ${paragraphs[startIdx + 1]}`
  }

  return truncateText(chosen, maxLen)
}

function appendCodeIfMissing(message, code, status) {
  let out = message
  if (typeof status === 'number' && Number.isFinite(status) && !out.includes(String(status))) {
    out = `${out} (HTTP ${status})`
  }
  if (typeof code === 'string' && code.trim() && code !== 'UNKNOWN' && !out.includes(code)) {
    out = `${out} [${code}]`
  }
  return out
}

/**
 * Classify turn/end reason into error notification status and readable summary.
 */
export function formatTurnEndError(reason, locale = 'zh') {
  const en = locale === 'en'
  if (!reason || typeof reason !== 'object') {
    return { isError: false, message: '' }
  }

  switch (reason.kind) {
    case 'error': {
      const err = reason.error
      const base = firstLine(err?.message) || (en ? 'Session ended with an error' : '会话执行发生错误')
      const msg = appendCodeIfMissing(base, err?.code, err?.status)
      return { isError: true, message: truncateText(msg, 110) }
    }
    case 'max-tokens':
      return {
        isError: true,
        message: en ? 'Stopped due to max token limit' : '输出达到最大长度限制而被截断',
      }
    case 'blocked':
      return {
        isError: true,
        message: en ? 'Execution step was blocked' : '执行步骤被策略拦截',
      }
    case 'aborted': {
      if (reason.reason?.kind === 'hook') {
        const detail = firstLine(reason.reason.reason)
        return {
          isError: true,
          message: detail
            ? truncateText(detail, 110)
            : en
              ? 'Execution stopped by hook'
              : '执行被钩子策略中止',
        }
      }
      return { isError: false, message: '' }
    }
    default:
      return { isError: false, message: '' }
  }
}

/**
 * Extract a concise single-line summary from an agent/error payload.
 */
export function formatAgentError(error, locale = 'zh') {
  const en = locale === 'en'
  const fallback = en ? 'Session encountered an unexpected error' : '会话执行过程中发生异常'
  if (!error) return fallback
  if (typeof error === 'string') {
    return truncateText(firstLine(error) || fallback, 110)
  }
  const base = firstLine(error.message) || firstLine(String(error)) || fallback
  const msg = appendCodeIfMissing(base, error.code, error.status)
  return truncateText(msg, 110)
}
