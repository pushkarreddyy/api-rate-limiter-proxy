import { type SVGProps } from 'react'
import { cn } from '@/lib/utils'

export function GatewayLogo({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      id='gateway-proxy-logo'
      viewBox='0 0 24 24'
      xmlns='http://www.w3.org/2000/svg'
      height='24'
      width='24'
      fill='none'
      stroke='currentColor'
      strokeWidth='2'
      strokeLinecap='round'
      strokeLinejoin='round'
      className={cn('size-5', className)}
      {...props}
    >
      <title>API Rate Limiter Proxy</title>
      <path d='M12 3a9 9 0 0 0-9 9h4' />
      <path d='M12 3a9 9 0 0 1 9 9h-4' />
      <path d='M12 13l4-4' />
      <circle cx='12' cy='13' r='2' />
      <path d='M5 19h14' />
    </svg>
  )
}
