import configPackage from '@iteam/config'
import type { ServiceAuthSettings } from '@onecore/utilities'
import dotenv from 'dotenv'
dotenv.config()

export interface Config {
  /** Check of the token core attaches to calls. Off by default. */
  serviceAuth: ServiceAuthSettings
  port: number
  health: {
    minimumMinutesBetweenRequests: number
  }
}

const config = configPackage({
  file: `${__dirname}/../config.json`,
  defaults: {
    serviceAuth: {
      mode: 'off',
      issuer: '',
      jwksUrl: '',
      audience: '',
      userClients: '',
      serviceClients: '',
    },
    port: 5091,
    health: {
      minimumMinutesBetweenRequests: 1,
    },
  },
})

export default {
  port: config.get('port'),
  serviceAuth: config.get('serviceAuth'),
  health: config.get('health'),
} as Config
