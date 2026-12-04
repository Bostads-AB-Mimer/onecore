import {
  AddComponentErrorCodes,
  ReplaceComponentErrorCodes,
} from '@onecore/types'

import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import { ProcessStatus } from '../../../common/types'
import * as factory from '../../../../test/factories'
import { addComponent } from '../add-component'
import { replaceComponent } from '../replace-component'

beforeEach(jest.resetAllMocks)

const componentId = '00000000-0000-0000-0004-000000000001'
const newComponentId = '00000000-0000-0000-0004-000000000002'
const oldSubtypeId = '00000000-0000-0000-0002-000000000009'
const existingModelId = '00000000-0000-0000-0003-000000000005'
const installationId = '00000000-0000-0000-0007-000000000001'

const base = {
  componentId,
  installationDate: '2026-12-01',
  sourceType: 'WORK_ORDER' as const,
  sourceId: 'od-1',
  actor: 'jdoe',
  serialNumber: 'SN-NEW-1',
}

const replacement = {
  component: factory.component.build({ id: newComponentId }),
  installationId,
  events: {
    replaced: factory.componentEvent.build({
      eventType: 'REPLACED',
      componentId,
      relatedComponentId: newComponentId,
      occurredAt: '2026-12-01',
    }),
    installed: factory.componentEvent.build({
      eventType: 'INSTALLED',
      componentId: newComponentId,
      relatedComponentId: componentId,
      occurredAt: '2026-12-01',
    }),
  },
  alreadyApplied: false,
}

const oldComponent = () =>
  factory.component.build({ id: componentId, subtypeId: oldSubtypeId })

describe('replaceComponent process', () => {
  it('with a modelId sends it straight to property without any model lookup', async () => {
    const getComponent = jest.spyOn(propertyBaseAdapter, 'getComponentById')
    const findModel = jest.spyOn(propertyBaseAdapter, 'findModelByExactName')
    const createModel = jest.spyOn(propertyBaseAdapter, 'createComponentModel')
    const replace = jest
      .spyOn(propertyBaseAdapter, 'replaceComponent')
      .mockResolvedValueOnce({ ok: true, data: replacement, statusCode: 201 })

    const result = await replaceComponent({
      ...base,
      modelId: existingModelId,
    })

    expect(result).toEqual({
      processStatus: ProcessStatus.successful,
      httpStatus: 201,
      data: replacement,
    })
    expect(replace).toHaveBeenCalledWith(componentId, {
      installationDate: '2026-12-01',
      sourceType: 'WORK_ORDER',
      sourceId: 'od-1',
      actor: 'jdoe',
      serialNumber: 'SN-NEW-1',
      modelId: existingModelId,
    })
    expect(getComponent).not.toHaveBeenCalled()
    expect(findModel).not.toHaveBeenCalled()
    expect(createModel).not.toHaveBeenCalled()
  })

  it('returns 200 when property says the replacement was already applied', async () => {
    const applied = { ...replacement, alreadyApplied: true }
    jest
      .spyOn(propertyBaseAdapter, 'replaceComponent')
      .mockResolvedValueOnce({ ok: true, data: applied, statusCode: 200 })

    const result = await replaceComponent({
      ...base,
      modelId: existingModelId,
    })

    expect(result).toEqual({
      processStatus: ProcessStatus.successful,
      httpStatus: 200,
      data: applied,
    })
  })

  it('with an existing modelName looks it up under the old subtype and does not create it', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getComponentById')
      .mockResolvedValueOnce({ ok: true, data: oldComponent() })
    const findModel = jest
      .spyOn(propertyBaseAdapter, 'findModelByExactName')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.componentModel.build({
          id: existingModelId,
          modelName: 'Bosch SMS68TI02E',
          componentSubtypeId: oldSubtypeId,
        }),
      })
    const createModel = jest.spyOn(propertyBaseAdapter, 'createComponentModel')
    const replace = jest
      .spyOn(propertyBaseAdapter, 'replaceComponent')
      .mockResolvedValueOnce({ ok: true, data: replacement, statusCode: 201 })

    const result = await replaceComponent({
      ...base,
      modelName: 'Bosch SMS68TI02E',
    })

    expect(result.httpStatus).toBe(201)
    expect(findModel).toHaveBeenCalledWith('Bosch SMS68TI02E', oldSubtypeId)
    expect(createModel).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith(componentId, {
      installationDate: '2026-12-01',
      sourceType: 'WORK_ORDER',
      sourceId: 'od-1',
      actor: 'jdoe',
      serialNumber: 'SN-NEW-1',
      modelId: existingModelId,
    })
  })

  it('with a new modelName and all four model fields creates the model under the old subtype and replaces with it', async () => {
    const createdModelId = '00000000-0000-0000-0003-000000000077'
    jest
      .spyOn(propertyBaseAdapter, 'getComponentById')
      .mockResolvedValueOnce({ ok: true, data: oldComponent() })
    jest
      .spyOn(propertyBaseAdapter, 'findModelByExactName')
      .mockResolvedValueOnce({ ok: false, err: 'not_found' })
    const createModel = jest
      .spyOn(propertyBaseAdapter, 'createComponentModel')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.componentModel.build({
          id: createdModelId,
          modelName: 'Electrolux EW6F',
          componentSubtypeId: oldSubtypeId,
        }),
      })
    const replace = jest
      .spyOn(propertyBaseAdapter, 'replaceComponent')
      .mockResolvedValueOnce({ ok: true, data: replacement, statusCode: 201 })

    const result = await replaceComponent({
      ...base,
      modelName: 'Electrolux EW6F',
      manufacturer: 'Electrolux',
      currentPrice: 7000,
      currentInstallPrice: 900,
      modelWarrantyMonths: 24,
    })

    expect(result.httpStatus).toBe(201)
    expect(createModel).toHaveBeenCalledWith(
      expect.objectContaining({
        modelName: 'Electrolux EW6F',
        componentSubtypeId: oldSubtypeId,
        manufacturer: 'Electrolux',
        currentPrice: 7000,
        currentInstallPrice: 900,
        warrantyMonths: 24,
      })
    )
    expect(replace).toHaveBeenCalledWith(
      componentId,
      expect.objectContaining({ modelId: createdModelId })
    )
  })

  it('with a new modelName without currentPrice returns 400 missing-model-fields and does not replace', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getComponentById')
      .mockResolvedValueOnce({ ok: true, data: oldComponent() })
    jest
      .spyOn(propertyBaseAdapter, 'findModelByExactName')
      .mockResolvedValueOnce({ ok: false, err: 'not_found' })
    const createModel = jest.spyOn(propertyBaseAdapter, 'createComponentModel')
    const replace = jest.spyOn(propertyBaseAdapter, 'replaceComponent')

    const result = await replaceComponent({
      ...base,
      modelName: 'Electrolux EW6F',
      manufacturer: 'Electrolux',
      currentInstallPrice: 900,
      modelWarrantyMonths: 24,
    })

    expect(result).toMatchObject({
      processStatus: ProcessStatus.failed,
      error: 'missing-model-fields',
      httpStatus: 400,
      response: { missingFields: ['currentPrice'] },
    })
    expect(createModel).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })

  it('returns 404 component-not-found when the old component does not exist on the modelName path', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getComponentById')
      .mockResolvedValueOnce({ ok: false, err: 'not_found' })
    const replace = jest.spyOn(propertyBaseAdapter, 'replaceComponent')

    const result = await replaceComponent({
      ...base,
      modelName: 'Electrolux EW6F',
    })

    expect(result).toMatchObject({
      processStatus: ProcessStatus.failed,
      error: 'component-not-found',
      httpStatus: 404,
    })
    expect(replace).not.toHaveBeenCalled()
  })

  it('returns 500 model-creation-failed when property fails to create the model', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getComponentById')
      .mockResolvedValueOnce({ ok: true, data: oldComponent() })
    jest
      .spyOn(propertyBaseAdapter, 'findModelByExactName')
      .mockResolvedValueOnce({ ok: false, err: 'not_found' })
    jest
      .spyOn(propertyBaseAdapter, 'createComponentModel')
      .mockResolvedValueOnce({ ok: false, err: 'upstream_error' })
    const replace = jest.spyOn(propertyBaseAdapter, 'replaceComponent')

    const result = await replaceComponent({
      ...base,
      modelName: 'Electrolux EW6F',
      manufacturer: 'Electrolux',
      currentPrice: 7000,
      currentInstallPrice: 900,
      modelWarrantyMonths: 24,
    })

    expect(result).toMatchObject({
      processStatus: ProcessStatus.failed,
      error: 'model-creation-failed',
      httpStatus: 500,
    })
    expect(replace).not.toHaveBeenCalled()
  })

  it('returns 409 conflicting-event with property reason', async () => {
    const reason = 'A renewal is already recorded for this work order'
    jest.spyOn(propertyBaseAdapter, 'replaceComponent').mockResolvedValueOnce({
      ok: false,
      err: ReplaceComponentErrorCodes.ConflictingEvent,
      statusCode: 409,
      message: reason,
    })

    const result = await replaceComponent({
      ...base,
      modelId: existingModelId,
    })

    expect(result).toEqual({
      processStatus: ProcessStatus.failed,
      error: 'conflicting-event',
      httpStatus: 409,
      response: { reason },
    })
  })

  it.each([
    [ReplaceComponentErrorCodes.NoActiveInstallation, 404],
    [ReplaceComponentErrorCodes.ModelSubtypeMismatch, 400],
    [ReplaceComponentErrorCodes.InternalError, 500],
  ] as const)(
    'maps property error %s to http status %i',
    async (code, status) => {
      jest
        .spyOn(propertyBaseAdapter, 'replaceComponent')
        .mockResolvedValueOnce({
          ok: false,
          err: code,
          statusCode: status,
          message: `reason for ${code}`,
        })

      const result = await replaceComponent({
        ...base,
        modelId: existingModelId,
      })

      expect(result).toEqual({
        processStatus: ProcessStatus.failed,
        error: code,
        httpStatus: status,
        response: { reason: `reason for ${code}` },
      })
    }
  )
})

describe('addComponent process after the shared model resolution', () => {
  it('still returns 400 MissingModelFields listing manufacturer for a new modelName without it', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getComponentSubtypeById')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.componentSubtype.build({
          id: oldSubtypeId,
          componentType: factory.componentType.build({
            category: factory.componentCategory.build({ type: 'EQUIPMENT' }),
          }),
        }),
      })
    jest
      .spyOn(propertyBaseAdapter, 'findModelByExactName')
      .mockResolvedValueOnce({ ok: false, err: 'not_found' })
    const createModel = jest.spyOn(propertyBaseAdapter, 'createComponentModel')
    const createComponent = jest.spyOn(propertyBaseAdapter, 'createComponent')

    const result = await addComponent({
      modelName: 'Electrolux EW6F',
      componentSubtypeId: oldSubtypeId,
      currentPrice: 7000,
      currentInstallPrice: 900,
      modelWarrantyMonths: 24,
      spaceId: 'ROOM-001',
      spaceType: 'OBJECT',
      installationDate: '2026-12-01',
      installationCost: 900,
    })

    expect(result).toEqual({
      processStatus: ProcessStatus.failed,
      error: AddComponentErrorCodes.MissingModelFields,
      httpStatus: 400,
      response: {
        message:
          'Model "Electrolux EW6F" does not exist. The following fields are required to create it: manufacturer',
        missingFields: ['manufacturer'],
      },
    })
    expect(createModel).not.toHaveBeenCalled()
    expect(createComponent).not.toHaveBeenCalled()
  })
})
