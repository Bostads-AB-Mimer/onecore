import configPackage from '@iteam/config'
import {
  type KnexConnectionParameters,
  type ServiceAuthSettings,
} from '@onecore/utilities'
import dotenv from 'dotenv'
import { projectRoot } from './dirname'

dotenv.config()

export interface Config {
  port: number
  applicationName: string
  xpandDatabase: KnexConnectionParameters
  contactsDatabase: KnexConnectionParameters
  xpandSoap: XpandSoapConfig
  logging: {
    enabled: boolean
  }
  serviceAuth: ServiceAuthSettings
}

/**
 * Connection parameters for Xpand's Incit SOAP service, used for the write
 * operations that have no database equivalent we can safely reproduce
 * (contact creation provisions a customer number, a role and a web account
 * server-side).
 *
 * `url` is intentionally allowed to be empty. When it is, the SOAP client
 * refuses to make any call at all and reports `write-backend-not-configured`.
 * That is what keeps test and CI runs — where these variables are deliberately
 * unset — from ever reaching a live Xpand environment.
 */
export interface XpandSoapConfig {
  url: string
  username: string
  password: string
  /** LCID for the language Xpand returns messages in. 1053 = Swedish. */
  messageCulture: string
  /** Xpand tenant/company selector. '001' is Mimer. */
  companyCode: string
  timeoutMs: number
}

const config = configPackage({
  file: `${projectRoot()}/config.json`,
  defaults: {
    port: 5093,
    applicationName: 'contacts',
    xpandDatabase: {
      healthCheckInterval: 1,
      healthCheckTimeUnit: 'm',
    },
    contactsDatabase: {
      healthCheckInterval: 1,
      healthCheckTimeUnit: 'm',
    },
    xpandSoap: {
      // Empty by default. An unset url disables the SOAP write path entirely
      // rather than falling back to some other environment — see XpandSoapConfig.
      //
      // Must point at the SAME Xpand environment as xpandDatabase: the
      // duplicate check that guards every create reads the database, while the
      // write goes through this url. A mismatched pair (database on test, SOAP
      // on production) makes that guard vacuous. The two cannot be asserted
      // against each other at startup — different hosts per protocol — so this
      // is a deployment-checklist item, as it already is for leasing's pair.
      url: '',
      username: '',
      password: '',
      messageCulture: '1053',
      companyCode: '001',
      timeoutMs: 30000,
    },
    logging: {
      enabled: true,
    },
    serviceAuth: {
      mode: 'off',
      issuer: '',
      jwksUrl: '',
      audience: '',
      userClients: '',
      serviceClients: '',
    },
  },
})

export default {
  port: config.get('port'),
  logging: config.get('logging'),
  applicationName: config.get('applicationName'),
  xpandDatabase: config.get('xpandDatabase'),
  contactsDatabase: config.get('contactsDatabase'),
  xpandSoap: config.get('xpandSoap'),
  serviceAuth: config.get('serviceAuth'),
} satisfies Config
