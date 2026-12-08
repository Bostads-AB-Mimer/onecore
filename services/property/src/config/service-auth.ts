import 'dotenv/config'
import type { ServiceAuthSettings } from '@onecore/utilities'

const settings: ServiceAuthSettings = {
  mode: process.env.SERVICE_AUTH__MODE || 'off',
  issuer: process.env.SERVICE_AUTH__ISSUER || '',
  jwksUrl: process.env.SERVICE_AUTH__JWKS_URL || '',
  audience: process.env.SERVICE_AUTH__AUDIENCE || '',
  userClients: process.env.SERVICE_AUTH__USER_CLIENTS || '',
  serviceClients: process.env.SERVICE_AUTH__SERVICE_CLIENTS || '',
}

export default settings
