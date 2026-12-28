import { Context, Next } from 'koa'

const clientErrorStatus = (err: unknown) =>
  err instanceof Error &&
  'status' in err &&
  typeof err.status === 'number' &&
  err.status >= 400 &&
  err.status < 500
    ? err.status
    : null

export default function errorHandler() {
  return async (ctx: Context, next: Next) => {
    try {
      await next()
    } catch (err: unknown) {
      const status = clientErrorStatus(err)
      if (status !== null && err instanceof Error) {
        ctx.status = status
        ctx.body = { message: err.message }
        return
      }

      ctx.status = 500
      ctx.body = { message: 'Internal server error' }
      ctx.app.emit('error', err)
    }
  }
}
