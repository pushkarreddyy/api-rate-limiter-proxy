import { Activity, FileCode2, Gauge, Layers } from 'lucide-react'
import { GatewayLogo } from '@/assets/logo'
import { type SidebarData } from '../types'

export const sidebarData: SidebarData = {
  user: {
    name: '@pushkarreddyy',
    email: 'api-rate-limiter-proxy',
    avatar: '',
  },
  teams: [
    {
      name: 'Edge Gateway v1',
      logo: GatewayLogo,
      plan: 'FastAPI + Redis Lua',
    },
    {
      name: 'Upstream Mock',
      logo: Layers,
      plan: 'localhost:9000',
    },
  ],
  navGroups: [
    {
      title: 'Gateway Console',
      items: [
        {
          title: 'Overview',
          url: '/',
          icon: Activity,
        },
        {
          title: 'Traffic Simulator',
          url: '/simulator',
          icon: Gauge,
          badge: 'Live Lua',
        },
        {
          title: 'Lua & Proxy Spec',
          url: '/architecture',
          icon: FileCode2,
        },
      ],
    },
  ],
}
