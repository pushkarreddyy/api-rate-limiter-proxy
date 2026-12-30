import { useNavigate, useRouter } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

export function NotFoundError() {
  const navigate = useNavigate()
  const { history } = useRouter()
  return (
    <div className='h-svh'>
      <div className='m-auto flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center'>
        <h1 className='text-[5rem] leading-tight font-bold tracking-tight'>
          404
        </h1>
        <span className='font-medium'>Gateway route not found</span>
        <p className='text-sm text-muted-foreground'>
          The requested console route does not exist in this SPA.
        </p>
        <div className='mt-4 flex gap-3'>
          <Button type='button' variant='outline' onClick={() => history.go(-1)}>
            Go Back
          </Button>
          <Button type='button' onClick={() => navigate({ to: '/' })}>
            Back to Overview
          </Button>
        </div>
      </div>
    </div>
  )
}

type GeneralErrorProps = React.HTMLAttributes<HTMLDivElement> & {
  minimal?: boolean
}

export function GeneralError({
  className,
  minimal = false,
}: GeneralErrorProps) {
  const navigate = useNavigate()
  const { history } = useRouter()
  return (
    <div className={cn('h-svh w-full', className)}>
      <div className='m-auto flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center'>
        {!minimal && (
          <h1 className='text-[5rem] leading-tight font-bold tracking-tight'>
            500
          </h1>
        )}
        <span className='font-medium'>Console rendering error</span>
        <p className='text-sm text-muted-foreground'>
          Please reset or return to the gateway overview.
        </p>
        {!minimal && (
          <div className='mt-4 flex gap-3'>
            <Button type='button' variant='outline' onClick={() => history.go(-1)}>
              Go Back
            </Button>
            <Button type='button' onClick={() => navigate({ to: '/' })}>
              Back to Overview
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
