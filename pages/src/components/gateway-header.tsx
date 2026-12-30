import { useLocation } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { TopNav } from '@/components/layout/top-nav'
import { Search } from '@/components/search'
import { ThemeSwitch } from '@/components/theme-switch'
import { Button } from '@/components/ui/button'

export function GatewayHeader() {
  const pathname = useLocation({
    select: (location) => location.pathname,
  })

  const links = [
    {
      title: 'Overview',
      href: '/',
      isActive: pathname === '/' || pathname === '',
    },
    {
      title: 'Traffic Simulator',
      href: '/simulator',
      isActive: pathname === '/simulator',
    },
    {
      title: 'Lua & Proxy Spec',
      href: '/architecture',
      isActive: pathname === '/architecture',
    },
  ]

  return (
    <Header fixed>
      <TopNav links={links} className='me-auto' />
      <Search placeholder='Jump to view...' />
      <ThemeSwitch />
      <Button asChild variant='outline' size='sm' className='hidden sm:inline-flex'>
        <a
          href='https://github.com/pushkarreddyy/api-rate-limiter-proxy'
          target='_blank'
          rel='noreferrer noopener'
        >
          <span>GitHub Repo</span>
          <ExternalLink className='size-3.5' />
        </a>
      </Button>
    </Header>
  )
}
