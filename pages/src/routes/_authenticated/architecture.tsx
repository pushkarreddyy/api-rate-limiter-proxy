import { createFileRoute } from '@tanstack/react-router'
import { Code2, ShieldCheck, Terminal, Workflow } from 'lucide-react'
import { GatewayHeader } from '@/components/gateway-header'
import { Main } from '@/components/layout/main'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

export const Route = createFileRoute('/_authenticated/architecture')({
  component: ArchitecturePage,
})

const LUA_SNIPPET = `local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_start = tonumber(ARGV[2])
local max_requests = tonumber(ARGV[3])
local ttl = tonumber(ARGV[4])
local member = ARGV[5]

-- 1. Prune expired entries outside sliding window
redis.call("ZREMRANGEBYSCORE", key, 0, window_start)

-- 2. Count surviving entries in current window
local current_count = redis.call("ZCARD", key)

if current_count < max_requests then
    redis.call("ZADD", key, now, member)
    redis.call("EXPIRE", key, ttl)
    return {1, max_requests - current_count - 1, now + (ttl - 1), 0}
else
    local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
    local retry_after = tonumber(oldest[2]) + (ttl - 1) - now
    if retry_after < 0 then retry_after = 1 end
    return {0, 0, now + retry_after, retry_after}
end`

const EDGE_CASES = [
  {
    issue: 'Sub-millisecond Burst Collisions',
    risk: 'Redis Sorted Sets deduplicate identical member names under concurrent bursts, undercounting requests.',
    mitigation: 'Unique UUID salt appended to every ZSET member (`{now}:{uuid4().hex[:8]}`).',
    source: 'src/rate_limiter.py',
  },
  {
    issue: 'Clock Skew & Negative Retry-After',
    risk: 'Small timestamp deltas can compute negative retry seconds in client wait hints.',
    mitigation: 'Lower-clamped in Lua (`if retry_after < 0 then retry_after = 1 end`) and rounded up in middleware.',
    source: 'src/rate_limiter.py',
  },
  {
    issue: 'Quota Underflow',
    risk: 'Rapid concurrency races could yield negative X-RateLimit-Remaining counts.',
    mitigation: 'Clamped remaining quota lower bound at zero (`math.max(0, max - count)`).',
    source: 'src/rate_limiter.py',
  },
  {
    issue: 'Zero-Division Latency Averages',
    risk: 'Cold startup with zero recorded requests triggers ZeroDivisionError on summary queries.',
    mitigation: 'Explicit denominator guard (`latency_sum / latency_count if latency_count > 0 else 0.0`).',
    source: 'src/analytics.py',
  },
  {
    issue: 'Memory Exhaustion (OOM) on Payloads',
    risk: 'Buffering large uploads/downloads in RAM stalls or crashes async workers.',
    mitigation: 'End-to-end async body streaming (`request.stream()` and `StreamingResponse(aiter_raw())`).',
    source: 'src/proxy.py',
  },
  {
    issue: 'RFC 9110 Hop-by-Hop Header Desync',
    risk: 'Forwarding `connection`, `transfer-encoding`, or `keep-alive` corrupts upstream framing.',
    mitigation: 'Explicit `_sanitize_headers()` strips all hop-by-hop headers in both directions.',
    source: 'src/proxy.py',
  },
]

function ArchitecturePage() {
  return (
    <>
      <GatewayHeader />

      <Main>
        <div className='mb-4'>
          <h1 className='text-2xl font-bold tracking-tight'>
            Lua Script &amp; Proxy Specification
          </h1>
          <p className='text-sm text-muted-foreground'>
            How FastAPI middleware, Redis Lua atomicity, and httpx streaming compose
            inside <code className='font-mono'>pushkarreddyy/api-rate-limiter-proxy</code>.
          </p>
        </div>

        <div className='grid gap-4 lg:grid-cols-12'>
          <Card className='lg:col-span-7'>
            <CardHeader>
              <CardTitle className='flex items-center gap-2'>
                <Code2 className='size-4 text-primary' />
                Atomic Redis Sliding Window Lua Script
              </CardTitle>
              <CardDescription>
                Single-roundtrip evaluation guarantees zero check-then-act race
                conditions under high concurrency
              </CardDescription>
            </CardHeader>
            <CardContent>
              <pre className='overflow-x-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs leading-relaxed'>
                {LUA_SNIPPET}
              </pre>
            </CardContent>
          </Card>

          <div className='space-y-4 lg:col-span-5'>
            <Card>
              <CardHeader>
                <CardTitle className='flex items-center gap-2'>
                  <Workflow className='size-4 text-primary' />
                  Middleware Pipeline (src/middleware.py)
                </CardTitle>
                <CardDescription>
                  Request flow executed on every proxy route
                </CardDescription>
              </CardHeader>
              <CardContent className='space-y-3 text-sm'>
                <div className='rounded-md border p-3'>
                  <div className='flex items-center justify-between'>
                    <span className='font-medium'>1. Bypass &amp; Identity Extraction</span>
                    <Badge variant='secondary'>key / ip</Badge>
                  </div>
                  <p className='mt-1 text-xs text-muted-foreground'>
                    Exempts <code className='font-mono'>/dashboard/*</code>,{' '}
                    <code className='font-mono'>/health</code>, and OpenAPI docs;
                    prioritizes <code className='font-mono'>X-API-Key</code> over
                    <code className='font-mono'> X-Forwarded-For</code>.
                  </p>
                </div>
                <div className='rounded-md border p-3'>
                  <div className='flex items-center justify-between'>
                    <span className='font-medium'>2. Fail-Open Rate Check</span>
                    <Badge variant='secondary'>Redis Lua</Badge>
                  </div>
                  <p className='mt-1 text-xs text-muted-foreground'>
                    Executes <code className='font-mono'>SlidingWindowRateLimiter.is_allowed()</code>.
                    If Redis drops mid-request, exceptions log safely and traffic
                    continues fail-open rather than blackholing users.
                  </p>
                </div>
                <div className='rounded-md border p-3'>
                  <div className='flex items-center justify-between'>
                    <span className='font-medium'>3. RFC 9110 Streaming Proxy</span>
                    <Badge variant='secondary'>httpx AsyncClient</Badge>
                  </div>
                  <p className='mt-1 text-xs text-muted-foreground'>
                    Forwards sanitized headers, streams body chunks with background
                    upstream close cleanup, and injects standard{' '}
                    <code className='font-mono'>X-RateLimit-*</code> headers.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className='flex items-center gap-2'>
                  <Terminal className='size-4 text-primary' />
                  Run &amp; Test Locally
                </CardTitle>
              </CardHeader>
              <CardContent>
                <pre className='overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed'>
{`docker compose up -d
uvicorn src.main:app --port 8000
pytest`}
                </pre>
              </CardContent>
            </Card>
          </div>
        </div>

        <Card className='mt-4'>
          <CardHeader>
            <CardTitle className='flex items-center gap-2'>
              <ShieldCheck className='size-4 text-primary' />
              Numerical Stability &amp; Protocol Edge-Case Mitigations
            </CardTitle>
            <CardDescription>
              Verified defenses implemented across rate limiter, analytics, and
              reverse-proxy layers
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Edge Case</TableHead>
                  <TableHead>Failure Mode</TableHead>
                  <TableHead>Implemented Mitigation</TableHead>
                  <TableHead>Module</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {EDGE_CASES.map((item) => (
                  <TableRow key={item.issue}>
                    <TableCell className='font-medium'>{item.issue}</TableCell>
                    <TableCell className='max-w-xs whitespace-normal text-xs text-muted-foreground'>
                      {item.risk}
                    </TableCell>
                    <TableCell className='max-w-sm whitespace-normal text-xs'>
                      {item.mitigation}
                    </TableCell>
                    <TableCell className='font-mono text-xs'>
                      {item.source}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </Main>
    </>
  )
}
