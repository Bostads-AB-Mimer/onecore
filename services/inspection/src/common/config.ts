import configPackage from '@iteam/config'
import type { ServiceAuthSettings } from '@onecore/utilities'
import dotenv from 'dotenv'
dotenv.config()

export interface Config {
  /** Check of the token core attaches to calls. Off by default. */
  serviceAuth: ServiceAuthSettings
  port: number
  inspectionDatabase: {
    host: string
    user: string
    password: string
    port: number
    database: string
  }
  xpandDatabase: {
    host: string
    user: string
    password: string
    port: number
    database: string
  }
  health: {
    inspectionDatabase: {
      systemName: string
      minimumMinutesBetweenRequests: number
    }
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
    port: 5090,
    inspectionDatabase: {
      host: '',
      user: '',
      password: '',
      port: 1438,
      database: '',
    },
    xpandDatabase: {
      host: '',
      user: '',
      password: '',
      port: 5432,
      database: '',
    },
    health: {
      inspectionDatabase: {
        systemName: 'inspection database',
        minimumMinutesBetweenRequests: 1,
      },
    },
  },
})

export default {
  port: config.get('port'),
  serviceAuth: config.get('serviceAuth'),
  inspectionDatabase: config.get('inspectionDatabase'),
  xpandDatabase: config.get('xpandDatabase'),
  health: config.get('health'),
} as Config
