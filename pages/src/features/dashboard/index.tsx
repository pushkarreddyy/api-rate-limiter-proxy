import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import {
  Activity,
  CheckCircle2,
  Clock3,
  Gauge,
  RotateCcw,
  ShieldAlert,
  Users,
  Zap,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { GatewayHeader } from '@/components/gateway-header'
import { Main } from '@/components/layout/main'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  advanceVirtualClock,
  buildThroughputBuckets,
  formatUtcClock,
  resetGatewayStore,
  sendBurst,
  sendSimulatedRequest,
  useGatewayStore,
} from '@/lib/proxy-simulator'

export function Dashboard() {
  const gateway = useGatewayStore()

  const stats = useMemo(() => {
    const total = gateway.logs.length
    const allowed = gateway.logs.filter((l) => l.statusCode === 200).length
    const throttled = gateway.logs.filter((l) => l.statusCode === 429).length
    const avgLatency =
      total > 0
        ? (
            gateway.logs.reduce((acc, item) => acc + item.latencyMs, 0) / total
          ).toFixed(2)
        : '0.00'
    const passRate = total > 0 ? ((allowed / total) * 100).toFixed(1) : '100.0'

    const consumers = Object.entries(gateway.zsets).map(([clientId, items]) => {
      const totalHits = gateway.logs.filter((l) => l.clientId === clientId).length
      const blockedHits = gateway.logs.filter(
        (l) => l.clientId === clientId && l.statusCode === 429
      ).length
      return {
        clientId,
        activeCount: items.length,
        totalHits,
        blockedHits,
        pct: Math.min(100, Math.round((items.length / gateway.maxRequests) * 100)),
      }
    })

    return { total, allowed, throttled, avgLatency, passRate, consumers }
  }, [gateway])

  const buckets = useMemo(
    () => buildThroughputBuckets(gateway.logs, gateway.virtualNow),
    [gateway.logs, gateway.virtualNow]
  )

  return (
    <>
      <GatewayHeader />

      <Main>
        <div className='mb-4 flex flex-wrap items-center justify-between gap-3'>
          <div>
            <h1 className='text-2xl font-bold tracking-tight'>
              API Gateway Telemetry
            </h1>
            <p className='text-sm text-muted-foreground'>
              Sliding window rate limiting backed by Redis Sorted Sets &amp; atomic
              Lua scripts (active policy: {gateway.maxRequests} req /{' '}
              {gateway.windowSeconds}s).
            </p>
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() =>
                sendSimulatedRequest('key:sk-partner-prod', 'GET', '/api/v1/users')
              }
            >
              <Zap className='size-3.5' />
              Probe sk-partner-prod
            </Button>
            <Button
              type='button'
              size='sm'
              onClick={() =>
                sendBurst('key:sk-partner-prod', 'POST', '/api/v1/orders', 5)
              }
            >
              Burst x5
            </Button>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={() => advanceVirtualClock(10)}
            >
              <Clock3 className='size-3.5' />
              +10s Clock
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={resetGatewayStore}
            >
              <RotateCcw className='size-3.5' />
              Reset
            </Button>
          </div>
        </div>

        <Tabs defaultValue='overview' className='space-y-4'>
          <TabsList>
            <TabsTrigger value='overview'>Overview</TabsTrigger>
            <TabsTrigger value='telemetry'>Redis Telemetry Keys</TabsTrigger>
          </TabsList>

          <TabsContent value='overview' className='space-y-4'>
            <div className='grid gap-4 sm:grid-cols-2 lg:grid-cols-4'>
              <Card>
                <CardHeader className='flex flex-row items-center justify-between space-y-0 pb-2'>
                  <CardTitle className='text-sm font-medium'>
                    Proxied Requests
                  </CardTitle>
                  <Activity className='size-4 text-muted-foreground' />
                </CardHeader>
                <CardContent>
                  <div className='text-2xl font-bold tabular-nums'>
                    {stats.total}
                  </div>
                  <p className='text-xs text-muted-foreground'>
                    Avg latency {stats.avgLatency} ms via httpx stream
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className='flex flex-row items-center justify-between space-y-0 pb-2'>
                  <CardTitle className='text-sm font-medium'>
                    Allowed (200 OK)
                  </CardTitle>
                  <CheckCircle2 className='size-4 text-emerald-600' />
                </CardHeader>
                <CardContent>
                  <div className='text-2xl font-bold tabular-nums'>
                    {stats.allowed}
                  </div>
                  <p className='text-xs text-muted-foreground'>
                    {stats.passRate}% window admission rate
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className='flex flex-row items-center justify-between space-y-0 pb-2'>
                  <CardTitle className='text-sm font-medium'>
                    Throttled (HTTP 429)
                  </CardTitle>
                  <ShieldAlert className='size-4 text-destructive' />
                </CardHeader>
                <CardContent>
                  <div className='text-2xl font-bold tabular-nums'>
                    {stats.throttled}
                  </div>
                  <p className='text-xs text-muted-foreground'>
                    Enforced with Retry-After floor &gt;= 1s
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className='flex flex-row items-center justify-between space-y-0 pb-2'>
                  <CardTitle className='text-sm font-medium'>
                    Active ZSET Keys
                  </CardTitle>
                  <Users className='size-4 text-muted-foreground' />
                </CardHeader>
                <CardContent>
                  <div className='text-2xl font-bold tabular-nums'>
                    {stats.consumers.length}
                  </div>
                  <p className='text-xs text-muted-foreground'>
                    Simulated UTC clock {formatUtcClock(gateway.virtualNow)}
                  </p>
                </CardContent>
              </Card>
            </div>

            <div className='grid grid-cols-1 gap-4 lg:grid-cols-7'>
              <Card className='lg:col-span-4'>
                <CardHeader>
                  <CardTitle>Sliding Window Throughput (6s Buckets)</CardTitle>
                  <CardDescription>
                    Live comparison of admitted upstream requests vs HTTP 429 rejections
                  </CardDescription>
                </CardHeader>
                <CardContent className='ps-2'>
                  <div className='h-[300px] w-full'>
                    <ResponsiveContainer width='100%' height='100%'>
                      <BarChart data={buckets}>
                        <CartesianGrid strokeDasharray='3 3' vertical={false} />
                        <XAxis
                          dataKey='bucket'
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip />
                        <Legend />
                        <Bar
                          dataKey='allowed'
                          name='Allowed (200)'
                          fill='var(--chart-1)'
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey='throttled'
                          name='Throttled (429)'
                          fill='var(--chart-3)'
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card className='lg:col-span-3'>
                <CardHeader className='flex flex-row items-center justify-between gap-2'>
                  <div>
                    <CardTitle>Consumer Quota Buckets</CardTitle>
                    <CardDescription>
                      Live ZCARD occupancy inside the current {gateway.windowSeconds}s window
                    </CardDescription>
                  </div>
                  <Button asChild variant='outline' size='sm'>
                    <Link to='/simulator'>
                      <Gauge className='size-3.5' />
                      Simulator
                    </Link>
                  </Button>
                </CardHeader>
                <CardContent className='space-y-4'>
                  {stats.consumers.map((c) => {
                    const isCapped = c.activeCount >= gateway.maxRequests
                    return (
                      <div key={c.clientId} className='space-y-1.5'>
                        <div className='flex items-center justify-between text-sm'>
                          <span className='font-mono text-xs font-medium'>
                            {c.clientId}
                          </span>
                          <div className='flex items-center gap-2'>
                            <span className='text-xs text-muted-foreground tabular-nums'>
                              {c.activeCount}/{gateway.maxRequests} active
                            </span>
                            <Badge variant={isCapped ? 'destructive' : 'secondary'}>
                              {isCapped ? 'Capped' : 'Healthy'}
                            </Badge>
                          </div>
                        </div>
                        <div className='h-2 w-full overflow-hidden rounded-full bg-secondary'>
                          <div
                            className={
                              isCapped
                                ? 'h-full bg-destructive transition-all'
                                : 'h-full bg-primary transition-all'
                            }
                            style={{ width: `${Math.max(4, c.pct)}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Recent Gateway Access Log</CardTitle>
                <CardDescription>
                  Latest evaluation decisions across middleware and sliding-window Lua
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>UTC Time</TableHead>
                      <TableHead>Consumer</TableHead>
                      <TableHead>Request</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Remaining</TableHead>
                      <TableHead className='text-end'>Latency</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {gateway.logs.slice(0, 8).map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className='font-mono text-xs tabular-nums'>
                          {formatUtcClock(row.timestamp)}
                        </TableCell>
                        <TableCell className='font-mono text-xs'>
                          {row.clientId}
                        </TableCell>
                        <TableCell className='font-mono text-xs'>
                          <span className='font-semibold'>{row.method}</span>{' '}
                          {row.path}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={row.statusCode === 200 ? 'secondary' : 'destructive'}
                            className='gap-1'
                          >
                            {row.statusCode === 200 ? (
                              <CheckCircle2 className='size-3' />
                            ) : (
                              <ShieldAlert className='size-3' />
                            )}
                            {row.statusCode === 200 ? '200 OK' : '429 Limited'}
                          </Badge>
                        </TableCell>
                        <TableCell className='tabular-nums'>
                          {row.remaining} / {row.limit}
                        </TableCell>
                        <TableCell className='text-end font-mono text-xs tabular-nums'>
                          {row.latencyMs} ms
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value='telemetry' className='space-y-4'>
            <Card>
              <CardHeader>
                <CardTitle>Redis Data Structures (src/analytics.py)</CardTitle>
                <CardDescription>
                  Production analytics uses a single pipelined Redis write per request without extra database dependencies
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Redis Key</TableHead>
                      <TableHead>Structure</TableHead>
                      <TableHead>FastAPI Route</TableHead>
                      <TableHead>Retention &amp; Guard</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell className='font-mono text-xs'>ratelimit:&lt;client&gt;</TableCell>
                      <TableCell>Sorted Set (ZSET)</TableCell>
                      <TableCell className='font-mono text-xs'>Middleware Lua</TableCell>
                      <TableCell>EXPIRE TTL = window_seconds; UUID salt prevents collisions</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className='font-mono text-xs'>analytics:rpm</TableCell>
                      <TableCell>Sorted Set (ZSET)</TableCell>
                      <TableCell className='font-mono text-xs'>GET /dashboard/api/rpm</TableCell>
                      <TableCell>Pruned via ZREMRANGEBYSCORE &lt; now - 3600</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className='font-mono text-xs'>analytics:status_codes</TableCell>
                      <TableCell>Hash (HINCRBY)</TableCell>
                      <TableCell className='font-mono text-xs'>GET /dashboard/api/errors</TableCell>
                      <TableCell>Buckets into 2xx, 3xx, 4xx, 5xx families</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className='font-mono text-xs'>analytics:consumers</TableCell>
                      <TableCell>Sorted Set (ZINCRBY)</TableCell>
                      <TableCell className='font-mono text-xs'>GET /dashboard/api/top-consumers</TableCell>
                      <TableCell>ZREVRANGE top 10 consumers WITHSCORES</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className='font-mono text-xs'>analytics:recent</TableCell>
                      <TableCell>List (LPUSH + LTRIM)</TableCell>
                      <TableCell className='font-mono text-xs'>GET /dashboard/api/recent</TableCell>
                      <TableCell>Capped at latest 200 JSON request logs</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </Main>
    </>
  )
}
