import { z } from 'zod'

export type OpenApiSchemaObject = Record<string, unknown>

const COMPONENTS_PREFIX = '#/components/schemas/'

/** An enum-keyed record lists its keys as `required` only; name them as properties. */
export const nameEnumRecordKeys = (
  zodSchema: z.core.$ZodType,
  jsonSchema: z.core.JSONSchema.BaseSchema
): void => {
  if (
    zodSchema._zod.def.type === 'record' &&
    jsonSchema.required &&
    typeof jsonSchema.additionalProperties === 'object'
  ) {
    const valueSchema = jsonSchema.additionalProperties
    jsonSchema.properties = Object.fromEntries(
      jsonSchema.required.map((key) => [key, valueSchema])
    )
    jsonSchema.additionalProperties = false
  }
}

const options = {
  target: 'openapi-3.0',
  io: 'input',
  unrepresentable: 'any',
  override: (ctx) => {
    // Dates travel as ISO strings, which JSON Schema cannot express from a z.date()
    if (ctx.zodSchema._zod.def.type === 'date') {
      ctx.jsonSchema.type = 'string'
      ctx.jsonSchema.format = 'date-time'
    }
    nameEnumRecordKeys(ctx.zodSchema, ctx.jsonSchema)
  },
} satisfies z.core.ToJSONSchemaParams

const toSchemaObject = (
  jsonSchema: z.core.JSONSchema.BaseSchema
): OpenApiSchemaObject => {
  const { $schema: _schema, $id: _id, ...rest } = jsonSchema
  return rest
}

/**
 * Converts a Zod schema to OpenAPI 3.0 component schemas, keyed by name.
 * Each entry in `definitions` becomes its own component and is referenced
 * with `#/components/schemas/<name>`; other reused sub-schemas are inlined.
 */
export function zodToOpenApiSchemas(
  name: string,
  schema: z.ZodType,
  definitions?: Record<string, z.ZodType>
): Record<string, OpenApiSchemaObject> {
  if (!definitions) {
    return { [name]: toSchemaObject(z.toJSONSchema(schema, options)) }
  }

  const registry = z.registry<{ id: string }>()
  for (const [definitionName, definition] of Object.entries(definitions)) {
    registry.add(definition, { id: definitionName })
  }
  if (!registry.has(schema)) {
    registry.add(schema, { id: name })
  }

  const { schemas } = z.toJSONSchema(registry, {
    ...options,
    uri: (id) => `${COMPONENTS_PREFIX}${id}`,
  })

  return Object.fromEntries(
    Object.entries(schemas).map(([id, jsonSchema]) => [
      id,
      toSchemaObject(jsonSchema),
    ])
  )
}
