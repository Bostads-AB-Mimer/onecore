import { AddComponentErrorCodes } from './add-component-error-codes'

enum ReplaceComponentErrorCodes {
  ValidationError = 'validation-error',
  MissingModelFields = AddComponentErrorCodes.MissingModelFields,
  DateBeforeInstallation = 'date-before-installation',
  ModelSubtypeMismatch = 'model-subtype-mismatch',
  ComponentNotFound = 'component-not-found',
  NoActiveInstallation = 'no-active-installation',
  ModelNotFound = 'model-not-found',
  ConflictingEvent = 'conflicting-event',
  ModelCreationFailed = 'model-creation-failed',
  InternalError = 'internal-error',
}

// HTTP status for each code, shared by the property service and core.
const replaceComponentErrorStatus: Record<
  ReplaceComponentErrorCodes,
  400 | 404 | 409 | 500
> = {
  [ReplaceComponentErrorCodes.ValidationError]: 400,
  [ReplaceComponentErrorCodes.MissingModelFields]: 400,
  [ReplaceComponentErrorCodes.DateBeforeInstallation]: 400,
  [ReplaceComponentErrorCodes.ModelSubtypeMismatch]: 400,
  [ReplaceComponentErrorCodes.ComponentNotFound]: 404,
  [ReplaceComponentErrorCodes.NoActiveInstallation]: 404,
  [ReplaceComponentErrorCodes.ModelNotFound]: 404,
  [ReplaceComponentErrorCodes.ConflictingEvent]: 409,
  [ReplaceComponentErrorCodes.ModelCreationFailed]: 500,
  [ReplaceComponentErrorCodes.InternalError]: 500,
}

export { ReplaceComponentErrorCodes, replaceComponentErrorStatus }
