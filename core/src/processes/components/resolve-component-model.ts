import { logger } from '@onecore/utilities'
import * as propertyBaseAdapter from '../../adapters/property-base-adapter'
import { components } from '../../adapters/property-base-adapter/generated/api-types'

type CreateModelRequest = components['schemas']['CreateComponentModelRequest']

export interface ResolveComponentModelRequest {
  modelName: CreateModelRequest['modelName']
  subtypeId: CreateModelRequest['componentSubtypeId']

  // Required only when no model with this name exists under the subtype
  manufacturer?: CreateModelRequest['manufacturer']
  currentPrice?: CreateModelRequest['currentPrice']
  currentInstallPrice?: CreateModelRequest['currentInstallPrice']
  modelWarrantyMonths?: CreateModelRequest['warrantyMonths']
  technicalSpecification?: CreateModelRequest['technicalSpecification']
  dimensions?: CreateModelRequest['dimensions']
  coclassCode?: CreateModelRequest['coclassCode']
}

export type ResolveComponentModelResult =
  | {
      ok: true
      model: { id: string; modelName: string; manufacturer: string }
      created: boolean
    }
  | { ok: false; err: 'missing-model-fields'; missingFields: string[] }
  | {
      ok: false
      err: 'model-rejected' | 'model-creation-failed' | 'lookup-failed'
    }

// Finds the model by exact name within the subtype, or creates it there when
// all model fields are given.
export const resolveComponentModel = async (
  request: ResolveComponentModelRequest
): Promise<ResolveComponentModelResult> => {
  const existing = await propertyBaseAdapter.findModelByExactName(
    request.modelName,
    request.subtypeId
  )

  if (existing.ok) {
    logger.info(
      { modelId: existing.data.id, modelName: request.modelName },
      'Found existing model by name'
    )
    return {
      ok: true,
      model: {
        id: existing.data.id,
        modelName: existing.data.modelName,
        manufacturer: existing.data.manufacturer,
      },
      created: false,
    }
  }

  if (existing.err !== 'not_found') {
    logger.error(
      { modelName: request.modelName, err: existing.err },
      'Error finding component model'
    )
    return { ok: false, err: 'lookup-failed' }
  }

  const {
    manufacturer,
    currentPrice,
    currentInstallPrice,
    modelWarrantyMonths,
  } = request

  if (
    !manufacturer ||
    currentPrice === undefined ||
    currentInstallPrice === undefined ||
    modelWarrantyMonths === undefined
  ) {
    const missingFields: string[] = []
    if (!manufacturer) missingFields.push('manufacturer')
    if (currentPrice === undefined) missingFields.push('currentPrice')
    if (currentInstallPrice === undefined)
      missingFields.push('currentInstallPrice')
    if (modelWarrantyMonths === undefined)
      missingFields.push('modelWarrantyMonths')
    return { ok: false, err: 'missing-model-fields', missingFields }
  }

  const created = await propertyBaseAdapter.createComponentModel({
    modelName: request.modelName,
    componentSubtypeId: request.subtypeId,
    manufacturer,
    currentPrice,
    currentInstallPrice,
    warrantyMonths: modelWarrantyMonths,
    technicalSpecification: request.technicalSpecification,
    dimensions: request.dimensions,
    coclassCode: request.coclassCode,
  })

  if (!created.ok) {
    if (created.err === 'bad_request') {
      logger.warn(
        { modelName: request.modelName, subtypeId: request.subtypeId },
        'Property rejected the component model'
      )
      return { ok: false, err: 'model-rejected' }
    }
    logger.error(
      { modelName: request.modelName, err: created.err },
      'Failed to create component model'
    )
    return { ok: false, err: 'model-creation-failed' }
  }

  logger.info(
    { modelId: created.data.id, modelName: request.modelName },
    'Created new component model'
  )
  return {
    ok: true,
    model: {
      id: created.data.id,
      modelName: created.data.modelName,
      manufacturer: created.data.manufacturer,
    },
    created: true,
  }
}
