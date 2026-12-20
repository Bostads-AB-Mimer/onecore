import KoaRouter from '@koa/router'
import { z } from 'zod'
import swaggerJSDoc from 'swagger-jsdoc'
import zodToJsonSchema from 'zod-to-json-schema'

const schemaRegistry: Record<string, ReturnType<typeof zodToJsonSchema>> = {}

export function registerSchema(name: string, schema: z.ZodType) {
  if (schemaRegistry[name]) {
    throw new Error(`Schema with name ${name} already exists`)
  }

  schemaRegistry[name] = zodToJsonSchema(schema, { $refStrategy: 'none' })
}

export function swaggerMiddleware({
  routes,
  serviceName,
}: {
  routes: string[]
  serviceName: string
}) {
  const router = new KoaRouter()

  router.get('/swagger.json', async (ctx) => {
    ctx.set('Content-Type', 'application/json')
    ctx.body = swaggerJSDoc({
      definition: {
        openapi: '3.0.0',
        info: { title: serviceName, version: '1.0.0' },
        components: { schemas: schemaRegistry },
      },
      apis: routes,
    })
  })

  return router.routes()
}
