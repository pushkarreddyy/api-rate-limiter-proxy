import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  CheckCircle2,
  Clock3,
  Send,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  CONSUMER_OPTIONS,
  ENDPOINT_OPTIONS,
  GATEWAY_PRESETS,
  type HttpMethod,
  advanceVirtualClock,
  flushConsumerKey,
  formatUtcClock,
  sendBurst,
  sendSimulatedRequest,
  updatePolicyConfig,
  useGatewayStore,
} from '@/lib/proxy-simulator'

export const Route = createFileRoute('/_authenticated/simulator')({
  component: SimulatorPage,
})

function SimulatorPage() {
  const gateway = useGatewayStore()
  const [selectedConsumer, setSelectedConsumer] = useState(
    CONSUMER_OPTIONS[0].value
  )
  const [customConsumer, setCustomConsumer] = useState('')
  const [method, setMethod] = useState<HttpMethod>('GET')
  const [path, setPath] = useState<string>(ENDPOINT_OPTIONS[0])

  const activeClientId =
    selectedConsumer === 'custom'
      ? customConsumer.trim() || 'ip:127.0.0.1'
      : selectedConsumer

  const activeMembers = gateway.zsets[activeClientId] ?? []
  const windowStart = gateway.virtualNow - gateway.windowSeconds

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    sendSimulatedRequest(activeClientId, method, path)
  }

  return (
    <>
      <GatewayHeader />

      <Main>
        <div className='mb-4'>
          <h1 className='text-2xl font-bold tracking-tight'>
            Redis Lua Traffic Simulator
          </h1>
          <p className='text-sm text-muted-foreground'>
            Step through <code className='font-mono'>ZREMRANGEBYSCORE</code>,{' '}
            <code className='font-mono'>ZCARD</code>,{' '}
            <code className='font-mono'>ZADD</code>, and lower-clamped{' '}
            <code className='font-mono'>Retry-After</code> headers against live
            per-consumer sorted sets.
          </p>
        </div>

        <div className='grid gap-4 lg:grid-cols-12'>
          <Card className='lg:col-span-5'>
            <CardHeader>
              <CardTitle>Request &amp; Quota Controls</CardTitle>
              <CardDescription>
                Configure sliding window size and issue single or burst requests
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className='space-y-5'>
                <fieldset className='space-y-2.5'>
                  <legend className='text-sm font-medium'>Policy Preset</legend>
                  <RadioGroup
                    value={gateway.presetId}
                    onValueChange={(val) => {
                      const preset = GATEWAY_PRESETS.find((p) => p.id === val)
                      if (preset) {
                        updatePolicyConfig(
                          preset.maxRequests,
                          preset.windowSeconds,
                          preset.id
                        )
                      }
                    }}
                    className='space-y-2'
                  >
                    {GATEWAY_PRESETS.map((preset) => (
                      <div
                        key={preset.id}
                        className='flex items-start gap-2.5 rounded-lg border p-2.5'
                      >
                        <RadioGroupItem
                          value={preset.id}
                          id={`preset-${preset.id}`}
                          className='mt-0.5'
                        />
                        <div className='grid gap-0.5'>
                          <Label
                            htmlFor={`preset-${preset.id}`}
                            className='text-sm font-medium'
                          >
                            {preset.label}
                          </Label>
                          <p className='text-xs text-muted-foreground'>
                            {preset.description}
                          </p>
                        </div>
                      </div>
                    ))}
                  </RadioGroup>
                </fieldset>

                <div className='grid grid-cols-2 gap-3'>
                  <div className='space-y-1.5'>
                    <Label htmlFor='max-requests-input'>
                      Max Requests (Limit)
                    </Label>
                    <Input
                      id='max-requests-input'
                      type='number'
                      min={1}
                      max={10000}
                      required
                      value={gateway.maxRequests}
                      onChange={(e) =>
                        updatePolicyConfig(
                          Number(e.target.value) || 1,
                          gateway.windowSeconds,
                          'custom'
                        )
                      }
                    />
                  </div>
                  <div className='space-y-1.5'>
                    <Label htmlFor='window-seconds-input'>
                      Window (Seconds)
                    </Label>
                    <Input
                      id='window-seconds-input'
                      type='number'
                      min={1}
                      max={3600}
                      required
                      value={gateway.windowSeconds}
                      onChange={(e) =>
                        updatePolicyConfig(
                          gateway.maxRequests,
                          Number(e.target.value) || 1,
                          'custom'
                        )
                      }
                    />
                  </div>
                </div>

                <fieldset className='space-y-2'>
                  <legend className='text-sm font-medium'>
                    Consumer Identifier (X-API-Key or Client IP)
                  </legend>
                  <RadioGroup
                    value={selectedConsumer}
                    onValueChange={setSelectedConsumer}
                    className='space-y-1.5'
                  >
                    {CONSUMER_OPTIONS.map((option) => (
                      <div
                        key={option.value}
                        className='flex items-center gap-2 text-sm'
                      >
                        <RadioGroupItem
                          value={option.value}
                          id={`consumer-${option.value}`}
                        />
                        <Label
                          htmlFor={`consumer-${option.value}`}
                          className='font-mono text-xs font-normal'
                        >
                          {option.label}
                        </Label>
                      </div>
                    ))}
                    <div className='flex items-center gap-2 text-sm'>
                      <RadioGroupItem value='custom' id='consumer-custom' />
                      <Label
                        htmlFor='consumer-custom'
                        className='text-xs font-normal'
                      >
                        Custom client identifier
                      </Label>
                    </div>
                  </RadioGroup>
                  {selectedConsumer === 'custom' && (
                    <div className='pt-1'>
                      <Label htmlFor='custom-client-id' className='sr-only'>
                        Custom Consumer ID
                      </Label>
                      <Input
                        id='custom-client-id'
                        placeholder='key:my-secret-key or ip:192.0.2.10'
                        value={customConsumer}
                        onChange={(e) => setCustomConsumer(e.target.value)}
                      />
                    </div>
                  )}
                </fieldset>

                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                  <div className='space-y-1.5'>
                    <Label htmlFor='http-method-select'>HTTP Method</Label>
                    <Select
                      value={method}
                      onValueChange={(v) => setMethod(v as HttpMethod)}
                    >
                      <SelectTrigger id='http-method-select' className='w-full'>
                        <SelectValue placeholder='Select method' />
                      </SelectTrigger>
                      <SelectContent>
                        {(['GET', 'POST', 'PUT', 'DELETE'] as HttpMethod[]).map(
                          (m) => (
                            <SelectItem key={m} value={m}>
                              {m}
                            </SelectItem>
                          )
                        )}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className='space-y-1.5'>
                    <Label htmlFor='endpoint-path-select'>Upstream Path</Label>
                    <Select value={path} onValueChange={setPath}>
                      <SelectTrigger id='endpoint-path-select' className='w-full'>
                        <SelectValue placeholder='Select upstream route' />
                      </SelectTrigger>
                      <SelectContent>
                        {ENDPOINT_OPTIONS.map((ep) => (
                          <SelectItem key={ep} value={ep}>
                            {ep}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className='flex flex-wrap gap-2 pt-1'>
                  <Button type='submit'>
                    <Send className='size-3.5' />
                    Send Request
                  </Button>
                  <Button
                    type='button'
                    variant='secondary'
                    onClick={() =>
                      sendBurst(activeClientId, method, path, 5)
                    }
                  >
                    <Zap className='size-3.5' />
                    Burst x5
                  </Button>
                  <Button
                    type='button'
                    variant='outline'
                    onClick={() => advanceVirtualClock(10)}
                  >
                    <Clock3 className='size-3.5' />
                    +10s Clock
                  </Button>
                  <Button
                    type='button'
                    variant='ghost'
                    onClick={() => flushConsumerKey(activeClientId)}
                  >
                    <Trash2 className='size-3.5' />
                    Flush Key
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <div className='space-y-4 lg:col-span-7'>
            <Card>
              <CardHeader className='flex flex-row items-center justify-between gap-2'>
                <div>
                  <CardTitle>Middleware Response Inspector</CardTitle>
                  <CardDescription>
                    Exact HTTP headers &amp; JSON emitted by{' '}
                    <code className='font-mono'>src/middleware.py</code>
                  </CardDescription>
                </div>
                {gateway.lastProbe && (
                  <Badge
                    aria-live='polite'
                    variant={
                      gateway.lastProbe.allowed ? 'secondary' : 'destructive'
                    }
                    className='gap-1'
                  >
                    {gateway.lastProbe.allowed ? (
                      <CheckCircle2 className='size-3.5' />
                    ) : (
                      <ShieldAlert className='size-3.5' />
                    )}
                    {gateway.lastProbe.allowed ? '200 OK' : '429 Too Many Requests'}
                  </Badge>
                )}
              </CardHeader>
              <CardContent className='grid gap-3 md:grid-cols-2'>
                <div className='rounded-lg border bg-muted/40 p-3'>
                  <div className='mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
                    Response Headers
                  </div>
                  {gateway.lastProbe ? (
                    <pre className='overflow-x-auto font-mono text-xs leading-relaxed'>
                      {Object.entries(gateway.lastProbe.headers)
                        .map(([k, v]) =>
                          k === 'HTTP/1.1' ? `${k} ${v}` : `${k}: ${v}`
                        )
                        .join('\n')}
                    </pre>
                  ) : (
                    <p className='text-xs text-muted-foreground'>
                      Key flushed — submit a request to inspect emitted headers.
                    </p>
                  )}
                </div>
                <div className='rounded-lg border bg-muted/40 p-3'>
                  <div className='mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
                    Response Body (JSON)
                  </div>
                  {gateway.lastProbe ? (
                    <pre className='overflow-x-auto font-mono text-xs leading-relaxed'>
                      {JSON.stringify(gateway.lastProbe.body, null, 2)}
                    </pre>
                  ) : (
                    <p className='text-xs text-muted-foreground'>
                      Waiting for next Lua evaluation...
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>
                  Redis ZSET State:{' '}
                  <code className='font-mono text-base'>
                    ratelimit:{activeClientId}
                  </code>
                </CardTitle>
                <CardDescription>
                  Window [{formatUtcClock(windowStart)} ..{' '}
                  {formatUtcClock(gateway.virtualNow)}] UTC &middot; ZCARD{' '}
                  {activeMembers.length}/{gateway.maxRequests} active stamps
                </CardDescription>
              </CardHeader>
              <CardContent>
                {activeMembers.length === 0 ? (
                  <p className='text-sm text-muted-foreground'>
                    No active request timestamps in this sliding window. Next
                    request starts fresh with remaining quota{' '}
                    {gateway.maxRequests - 1}.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Sorted Set Member (UUID Salted)</TableHead>
                        <TableHead>Route</TableHead>
                        <TableHead>Score (UTC)</TableHead>
                        <TableHead className='text-end'>Expires In</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeMembers.map((member) => {
                        const expiresIn = Math.max(
                          0,
                          member.timestamp +
                            gateway.windowSeconds -
                            gateway.virtualNow
                        )
                        return (
                          <TableRow key={member.memberId}>
                            <TableCell className='font-mono text-xs'>
                              {member.memberId}
                            </TableCell>
                            <TableCell className='font-mono text-xs'>
                              {member.method} {member.path}
                            </TableCell>
                            <TableCell className='font-mono text-xs tabular-nums'>
                              {formatUtcClock(member.timestamp)}
                            </TableCell>
                            <TableCell className='text-end font-mono text-xs tabular-nums'>
                              {expiresIn.toFixed(1)}s
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </Main>
    </>
  )
}
