import { z } from 'zod'

import type { OpenApiSchemaObject } from './zod-to-openapi'

// Fields zod 3 left out of `required`: defaulted ones and any/unknown
const notRequiredTypes = ['default', 'prefault', 'any', 'unknown']
const isDefaulted = (schema: z.core.$ZodType): boolean =>
  notRequiredTypes.includes(schema._zod.def.type)

const options = {
  target: 'openapi-3.0',
  io: 'output',
  unrepresentable: 'any',
  override: ({ zodSchema, jsonSchema }) => {
    const def = zodSchema._zod.def
    if (def.type === 'date') {
      jsonSchema.type = 'string'
      jsonSchema.format = 'date-time'
    } else if (def.type === 'undefined') {
      // A body that must be absent, e.g. a 204 response
      jsonSchema.not = {}
    } else if (def.type === 'union' && jsonSchema.oneOf) {
      jsonSchema.anyOf = jsonSchema.oneOf
      delete jsonSchema.oneOf
    } else if (def.type === 'object' && jsonSchema.required) {
      const defaulted = Object.entries(def.shape)
        .filter(([, field]) => isDefaulted(field))
        .map(([key]) => key)
      jsonSchema.required = jsonSchema.required.filter(
        (key) => !defaulted.includes(key)
      )
      if (jsonSchema.required.length === 0) delete jsonSchema.required
    } else if (def.type === 'string' && jsonSchema.format === 'email') {
      delete jsonSchema.pattern
    } else if (
      jsonSchema.type === 'integer' &&
      jsonSchema.minimum === Number.MIN_SAFE_INTEGER &&
      jsonSchema.maximum === Number.MAX_SAFE_INTEGER
    ) {
      delete jsonSchema.minimum
      delete jsonSchema.maximum
    }
    // An enum-keyed record lists its keys as `required` only; name them as properties
    if (
      def.type === 'record' &&
      jsonSchema.required &&
      typeof jsonSchema.additionalProperties === 'object'
    ) {
      const valueSchema = jsonSchema.additionalProperties
      jsonSchema.properties = Object.fromEntries(
        jsonSchema.required.map((key) => [key, valueSchema])
      )
      jsonSchema.additionalProperties = false
    }
    // koa-okapi-router reads `properties` on every object schema, records included
    if (jsonSchema.type === 'object' && !jsonSchema.properties) {
      jsonSchema.properties = {}
    }
  },
} satisfies z.core.ToJSONSchemaParams

/**
 * Drop-in for `z.toJSONSchema` handed to koa-okapi-router, which calls it
 * without options. Keeps the OpenAPI 3.0 shape the v1 contract was built on.
 */
export function okapiToJSONSchema(schema: z.ZodType): OpenApiSchemaObject {
  const { $schema: _schema, ...rest } = z.toJSONSchema(schema, options)
  return rest
}

/** The zod namespace with `toJSONSchema` replaced, for makeOkapiRouter's `schema.zod`. */
export const okapiZod = { ...z, toJSONSchema: okapiToJSONSchema }
