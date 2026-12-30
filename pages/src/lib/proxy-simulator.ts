import { useSyncExternalStore } from 'react'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

export interface ZSetMember {
  memberId: string
  timestamp: number
  method: HttpMethod
  path: string
}

export interface RequestLogEntry {
  id: string
  timestamp: number
  clientId: string
  method: HttpMethod
  path: string
  statusCode: 200 | 429
  latencyMs: number
  remaining: number
  limit: number
  prunedOnCheck: number
}

export interface LastProbeResult {
  clientId: string
  method: HttpMethod
  path: string
  statusCode: 200 | 429
  allowed: boolean
  currentCount: number
  prunedCount: number
  limit: number
  remaining: number
  windowSeconds: number
  resetAt: number
  retryAfterSeconds: number | null
  headers: Record<string, string>
  body: Record<string, unknown>
}

export interface GatewayPreset {
  id: string
  label: string
  maxRequests: number
  windowSeconds: number
  description: string
}

export const GATEWAY_PRESETS: GatewayPreset[] = [
  {
    id: 'demo-burst',
    label: 'Demo Sliding Window (5 req / 30s)',
    maxRequests: 5,
    windowSeconds: 30,
    description: 'Tight window so you can trigger HTTP 429 within a few clicks.',
  },
  {
    id: 'prod-default',
    label: 'Default Proxy (.env 100 req / 60s)',
    maxRequests: 100,
    windowSeconds: 60,
    description: 'Matches src/config.py RATE_LIMIT_MAX_REQUESTS=100, WINDOW=60.',
  },
  {
    id: 'strict-edge',
    label: 'Strict Auth Guard (3 req / 15s)',
    maxRequests: 3,
    windowSeconds: 15,
    description: 'Aggressive per-key burst cap matching high-sensitivity endpoints.',
  },
]

export const CONSUMER_OPTIONS = [
  {
    value: 'key:sk-partner-prod',
    label: 'API Key: sk-partner-prod',
    hint: 'X-API-Key header quota (4/5 used initially)',
  },
  {
    value: 'ip:203.0.113.14',
    label: 'Client IP: 203.0.113.14',
    hint: 'Forwarded fallback client IP',
  },
  {
    value: 'key:sk-mobile-v2',
    label: 'API Key: sk-mobile-v2',
    hint: 'Mobile client key',
  },
  {
    value: 'ip:198.51.100.77',
    label: 'Client IP: 198.51.100.77',
    hint: 'Burst test source IP',
  },
]

export const ENDPOINT_OPTIONS = [
  '/api/v1/users',
  '/api/v1/orders',
  '/api/v1/stream',
  '/api/v1/tokens',
  '/dashboard/api/summary',
  '/health',
]

export interface GatewayState {
  virtualNow: number
  presetId: string
  maxRequests: number
  windowSeconds: number
  zsets: Record<string, ZSetMember[]>
  logs: RequestLogEntry[]
  lastProbe: LastProbeResult | null
  sequence: number
}

const BASE_EPOCH = 1767110400

function hexSalt(seq: number): string {
  const mixed = ((seq * 2654435761) >>> 0).toString(16).padStart(8, '0')
  return mixed.slice(0, 8)
}

/**
 * Mirrors src/rate_limiter.py RATE_LIMIT_LUA verbatim:
 *   1. ZREMRANGEBYSCORE key 0 window_start  (prunes ts <= now - window)
 *   2. ZCARD key
 *   3. If count < max_requests -> ZADD + EXPIRE
 *      Else -> ZRANGE 0 0 WITHSCORES -> lower-clamped retry_after >= 1s
 */
function runLuaEvaluation(
  entries: ZSetMember[],
  now: number,
  maxRequests: number,
  windowSeconds: number,
  clientId: string,
  method: HttpMethod,
  path: string,
  seq: number
): { nextEntries: ZSetMember[]; result: LastProbeResult; log: RequestLogEntry } {
  const ttl = Math.max(1, windowSeconds)
  const windowStart = now - ttl
  const active = entries.filter((item) => item.timestamp > windowStart)
  const prunedCount = entries.length - active.length
  const currentCount = active.length

  if (currentCount < maxRequests) {
    const memberId = `${now.toFixed(3)}:${hexSalt(seq)}`
    const nextEntries = [...active, { memberId, timestamp: now, method, path }]
    const remaining = Math.max(0, maxRequests - currentCount - 1)
    const resetAt = now + Math.max(0, ttl - 1)
    const resetEpoch = Math.floor(resetAt)

    const headers: Record<string, string> = {
      'HTTP/1.1': '200 OK',
      'X-RateLimit-Limit': String(maxRequests),
      'X-RateLimit-Remaining': String(remaining),
      'X-RateLimit-Reset': String(resetEpoch),
      'X-Forwarded-For': clientId.startsWith('ip:') ? clientId.slice(3) : '203.0.113.14',
    }

    const latencyMs = Number((6.4 + ((seq * 7) % 19) * 0.4).toFixed(2))
    const body =
      path === '/health'
        ? { status: 'healthy', redis: 'connected' }
        : {
            proxied: true,
            upstream_path: path,
            method,
            consumer: clientId,
            active_zset_entries: nextEntries.length,
          }

    return {
      nextEntries,
      result: {
        clientId,
        method,
        path,
        statusCode: 200,
        allowed: true,
        currentCount: nextEntries.length,
        prunedCount,
        limit: maxRequests,
        remaining,
        windowSeconds: ttl,
        resetAt,
        retryAfterSeconds: null,
        headers,
        body,
      },
      log: {
        id: `req-${seq}`,
        timestamp: now,
        clientId,
        method,
        path,
        statusCode: 200,
        latencyMs,
        remaining,
        limit: maxRequests,
        prunedOnCheck: prunedCount,
      },
    }
  }

  const oldest = active[0]?.timestamp ?? now
  const rawRetry = oldest + Math.max(0, ttl - 1) - now
  const clampedRetry = rawRetry < 0 ? 1 : rawRetry
  const retryAfterHeader = Math.floor(clampedRetry) + 1
  const resetAt = now + clampedRetry
  const resetEpoch = Math.floor(resetAt)

  const headers: Record<string, string> = {
    'HTTP/1.1': '429 Too Many Requests',
    'X-RateLimit-Limit': String(maxRequests),
    'X-RateLimit-Remaining': '0',
    'X-RateLimit-Reset': String(resetEpoch),
    'Retry-After': String(retryAfterHeader),
  }

  const latencyMs = Number((1.1 + (seq % 5) * 0.25).toFixed(2))

  return {
    nextEntries: active,
    result: {
      clientId,
      method,
      path,
      statusCode: 429,
      allowed: false,
      currentCount,
      prunedCount,
      limit: maxRequests,
      remaining: 0,
      windowSeconds: ttl,
      resetAt,
      retryAfterSeconds: retryAfterHeader,
      headers,
      body: {
        error: 'rate_limit_exceeded',
        message: `Too many requests. Try again in ${retryAfterHeader} seconds.`,
        retry_after: retryAfterHeader,
      },
    },
    log: {
      id: `req-${seq}`,
      timestamp: now,
      clientId,
      method,
      path,
      statusCode: 429,
      latencyMs,
      remaining: 0,
      limit: maxRequests,
      prunedOnCheck: prunedCount,
    },
  }
}

function buildInitialState(): GatewayState {
  const seededEvents: Array<{
    offsetSec: number
    clientId: string
    method: HttpMethod
    path: string
  }> = [
    { offsetSec: 3, clientId: 'ip:203.0.113.14', method: 'GET', path: '/api/v1/users' },
    { offsetSec: 5, clientId: 'key:sk-mobile-v2', method: 'GET', path: '/api/v1/orders' },
    { offsetSec: 8, clientId: 'ip:198.51.100.77', method: 'POST', path: '/api/v1/orders' },
    { offsetSec: 11, clientId: 'key:sk-partner-prod', method: 'GET', path: '/api/v1/users' },
    { offsetSec: 13, clientId: 'ip:198.51.100.77', method: 'POST', path: '/api/v1/orders' },
    { offsetSec: 15, clientId: 'key:sk-mobile-v2', method: 'GET', path: '/api/v1/stream' },
    { offsetSec: 17, clientId: 'ip:198.51.100.77', method: 'POST', path: '/api/v1/tokens' },
    { offsetSec: 19, clientId: 'key:sk-partner-prod', method: 'POST', path: '/api/v1/users' },
    { offsetSec: 21, clientId: 'ip:198.51.100.77', method: 'POST', path: '/api/v1/tokens' },
    { offsetSec: 23, clientId: 'ip:198.51.100.77', method: 'POST', path: '/api/v1/tokens' },
    { offsetSec: 24, clientId: 'ip:198.51.100.77', method: 'POST', path: '/api/v1/tokens' },
    { offsetSec: 25, clientId: 'key:sk-partner-prod', method: 'GET', path: '/api/v1/orders' },
    { offsetSec: 26, clientId: 'ip:203.0.113.14', method: 'PUT', path: '/api/v1/users' },
    { offsetSec: 28, clientId: 'key:sk-partner-prod', method: 'GET', path: '/api/v1/users' },
  ]

  const zsets: Record<string, ZSetMember[]> = {
    'key:sk-partner-prod': [],
    'ip:203.0.113.14': [],
    'key:sk-mobile-v2': [],
    'ip:198.51.100.77': [],
  }
  const logs: RequestLogEntry[] = []
  let lastProbe: LastProbeResult | null = null
  let seq = 1

  for (const ev of seededEvents) {
    const now = BASE_EPOCH + ev.offsetSec
    const existing = zsets[ev.clientId] ?? []
    const step = runLuaEvaluation(existing, now, 5, 30, ev.clientId, ev.method, ev.path, seq)
    zsets[ev.clientId] = step.nextEntries
    logs.unshift(step.log)
    lastProbe = step.result
    seq += 1
  }

  return {
    virtualNow: BASE_EPOCH + 29,
    presetId: 'demo-burst',
    maxRequests: 5,
    windowSeconds: 30,
    zsets,
    logs,
    lastProbe,
    sequence: seq,
  }
}

let state: GatewayState = buildInitialState()
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeGateway(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getGatewaySnapshot(): GatewayState {
  return state
}

export function useGatewayStore(): GatewayState {
  return useSyncExternalStore(subscribeGateway, getGatewaySnapshot, getGatewaySnapshot)
}

export function updatePolicyConfig(maxRequests: number, windowSeconds: number, presetId = 'custom') {
  const safeMax = Math.max(1, Math.min(10000, Math.floor(maxRequests)))
  const safeWin = Math.max(1, Math.min(3600, Math.floor(windowSeconds)))
  state = {
    ...state,
    presetId,
    maxRequests: safeMax,
    windowSeconds: safeWin,
  }
  emit()
}

export function sendSimulatedRequest(clientId: string, method: HttpMethod, path: string) {
  const now = Number((state.virtualNow + 0.35).toFixed(2))
  const currentEntries = state.zsets[clientId] ?? []
  const step = runLuaEvaluation(
    currentEntries,
    now,
    state.maxRequests,
    state.windowSeconds,
    clientId,
    method,
    path,
    state.sequence
  )

  state = {
    ...state,
    virtualNow: now,
    zsets: {
      ...state.zsets,
      [clientId]: step.nextEntries,
    },
    logs: [step.log, ...state.logs].slice(0, 80),
    lastProbe: step.result,
    sequence: state.sequence + 1,
  }
  emit()
}

export function sendBurst(clientId: string, method: HttpMethod, path: string, count: number) {
  const safeCount = Math.max(1, Math.min(20, count))
  for (let i = 0; i < safeCount; i += 1) {
    sendSimulatedRequest(clientId, method, path)
  }
}

export function advanceVirtualClock(seconds: number) {
  const nextNow = Number((state.virtualNow + seconds).toFixed(2))
  const cutoff = nextNow - state.windowSeconds
  const nextZsets: Record<string, ZSetMember[]> = {}

  for (const [key, list] of Object.entries(state.zsets)) {
    nextZsets[key] = list.filter((item) => item.timestamp > cutoff)
  }

  state = {
    ...state,
    virtualNow: nextNow,
    zsets: nextZsets,
  }
  emit()
}

export function flushConsumerKey(clientId: string) {
  state = {
    ...state,
    zsets: {
      ...state.zsets,
      [clientId]: [],
    },
    lastProbe: null,
  }
  emit()
}

export function resetGatewayStore() {
  state = buildInitialState()
  emit()
}

export function formatUtcClock(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000)
  return date.toISOString().slice(11, 19)
}

export function buildThroughputBuckets(logs: RequestLogEntry[], virtualNow: number) {
  const buckets = Array.from({ length: 6 }, (_, idx) => {
    const startOffset = (5 - idx) * 6
    const endOffset = startOffset + 6
    return {
      bucket: idx === 5 ? 'Now' : `-${endOffset}s..-${startOffset}s`,
      allowed: 0,
      throttled: 0,
      minAge: startOffset,
      maxAge: endOffset,
    }
  })

  for (const entry of logs) {
    const age = virtualNow - entry.timestamp
    if (age < 0 || age >= 36) continue
    const bucketFromRight = Math.min(5, Math.floor(age / 6))
    const target = buckets[5 - bucketFromRight]
    if (!target) continue
    if (entry.statusCode === 200) {
      target.allowed += 1
    } else {
      target.throttled += 1
    }
  }

  return buckets
}
