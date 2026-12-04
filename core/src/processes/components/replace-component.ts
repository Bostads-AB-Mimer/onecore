import { z } from 'zod'
import { logger } from '@onecore/utilities'
import {
  property,
  ReplaceComponentErrorCodes,
  replaceComponentErrorStatus,
} from '@onecore/types'

import { ProcessError, ProcessResult, ProcessStatus } from '../../common/types'
import * as propertyBaseAdapter from '../../adapters/property-base-adapter'
import { ReplaceComponentProcessRequestSchema } from '../../services/property-base-service/schemas'
import { resolveComponentModel } from './resolve-component-model'

//
// PROCESS (Replace Component)
//
// Description: A component marked Utbytt on a work order is replaced by a new
// component of the chosen model in the same space. Property does the whole
// replacement in one transaction and answers a repeat with the stored result.
//
// Steps:
// 1. With modelName: load the old component and find or create the model under
//    its subtype. With modelId: skip straight to step 2.
// 2. Ask property to replace the component.
//
// Error Recovery: none needed. A model created in step 1 is reusable and the
// replacement itself is a single transaction.
//

export type ReplaceComponentProcessRequest = z.infer<
  typeof ReplaceComponentProcessRequestSchema
>

type ModelIdResult =
  | { ok: true; modelId: string }
  | { ok: false; failure: ProcessError<ReplaceComponentErrorCodes> }

const fail = (
  error: ReplaceComponentErrorCodes,
  response: { reason: string; missingFields?: string[] }
): { ok: false; failure: ProcessError<ReplaceComponentErrorCodes> } => ({
  ok: false,
  failure: {
    processStatus: ProcessStatus.failed,
    error,
    httpStatus: replaceComponentErrorStatus[error],
    response,
  },
})

// Finds or creates the model by name under the old component's subtype.
const modelIdFromName = async (
  request: ReplaceComponentProcessRequest
): Promise<ModelIdResult> => {
  const { componentId, modelName } = request
  if (!modelName) {
    return fail(ReplaceComponentErrorCodes.ValidationError, {
      reason: 'Give exactly one of modelId and modelName',
    })
  }

  const component = await propertyBaseAdapter.getComponentById(componentId)
  if (!component.ok) {
    if (component.err === 'not_found') {
      logger.warn({ componentId }, 'Component to replace not found')
      return fail(ReplaceComponentErrorCodes.ComponentNotFound, {
        reason: `Component ${componentId} not found.`,
      })
    }
    logger.error(
      { componentId, err: component.err },
      'Failed to load the component to replace'
    )
    return fail(ReplaceComponentErrorCodes.InternalError, {
      reason: `Could not load component ${componentId}.`,
    })
  }

  const resolved = await resolveComponentModel({
    modelName,
    subtypeId: component.data.subtypeId,
    manufacturer: request.manufacturer,
    currentPrice: request.currentPrice,
    currentInstallPrice: request.currentInstallPrice,
    modelWarrantyMonths: request.modelWarrantyMonths,
  })

  if (resolved.ok) {
    return { ok: true, modelId: resolved.model.id }
  }

  switch (resolved.err) {
    case 'missing-model-fields':
      return fail(ReplaceComponentErrorCodes.MissingModelFields, {
        reason: `Model "${modelName}" does not exist. The following fields are required to create it: ${resolved.missingFields.join(', ')}`,
        missingFields: resolved.missingFields,
      })
    case 'model-rejected':
      return fail(ReplaceComponentErrorCodes.ValidationError, {
        reason: `Property rejected the component model "${modelName}".`,
      })
    case 'model-creation-failed':
      return fail(ReplaceComponentErrorCodes.ModelCreationFailed, {
        reason: `Failed to create component model "${modelName}".`,
      })
    case 'lookup-failed':
      return fail(ReplaceComponentErrorCodes.InternalError, {
        reason: `Error looking up component model "${modelName}".`,
      })
  }
}

export const replaceComponent = async (
  request: ReplaceComponentProcessRequest
): Promise<
  ProcessResult<property.ReplaceComponentResponse, ReplaceComponentErrorCodes>
> => {
  const model: ModelIdResult = request.modelId
    ? { ok: true, modelId: request.modelId }
    : await modelIdFromName(request)

  if (!model.ok) {
    return model.failure
  }

  const result = await propertyBaseAdapter.replaceComponent(
    request.componentId,
    {
      installationDate: request.installationDate,
      sourceType: request.sourceType,
      sourceId: request.sourceId,
      actor: request.actor,
      serialNumber: request.serialNumber,
      modelId: model.modelId,
    }
  )

  if (!result.ok) {
    return {
      processStatus: ProcessStatus.failed,
      error: result.err,
      httpStatus: replaceComponentErrorStatus[result.err],
      response: {
        // A 400 from property's body validation carries no reason
        reason: result.message ?? `The replacement failed: ${result.err}.`,
      },
    }
  }

  return {
    processStatus: ProcessStatus.successful,
    httpStatus: result.statusCode === 201 ? 201 : 200,
    data: result.data,
  }
}
