import { z } from 'zod'
import {
  zodToOpenApiSchemas,
  type OpenApiSchemaObject,
} from '@onecore/utilities'

export const schemaRegistry: Record<string, OpenApiSchemaObject> = {}

export function registerSchema<T extends z.ZodType>(
  name: string,
  schema: T,
  definitions?: Record<string, z.ZodType>
) {
  Object.assign(schemaRegistry, zodToOpenApiSchemas(name, schema, definitions))
}
