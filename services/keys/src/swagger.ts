import { schemaRegistry } from './utils/openapi'

const basePath = __dirname

export const swaggerSpec = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'onecore-keys',
      version: '1.0.0',
    },
    components: {
      schemas: {},
      // Responses from service auth (serviceAuth / requireCallerRole in
      // @onecore/utilities), referenced by the routes that check roles.
      responses: {
        ServiceAuthRejected: {
          description:
            'Service auth rejected the token: missing, invalid, expired, from an unknown client, or not meant only for the services.',
          headers: {
            'x-onecore-service-auth': {
              description:
                'Always `rejected`, so core can tell this 401 apart from one the route itself returns.',
              schema: { type: 'string', enum: ['rejected'] },
            },
          },
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  error: { type: 'string', example: 'unauthorized' },
                  reason: { type: 'string', example: 'missing-token' },
                },
              },
            },
          },
        },
        ServiceAuthForbidden: {
          description:
            "The staff member lacks the route's role, or the caller is core's own token and the route needs a staff member.",
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  error: { type: 'string', example: 'forbidden' },
                  reason: { type: 'string', example: 'insufficient-role' },
                },
              },
            },
          },
        },
      },
    },
  },
  apis: [`${basePath}/services/key-service/routes/*.{ts,js}`],
}

export function updateSwaggerSchemas() {
  swaggerSpec.definition.components.schemas = {
    ...swaggerSpec.definition.components.schemas,
    ...schemaRegistry,
  }
}
