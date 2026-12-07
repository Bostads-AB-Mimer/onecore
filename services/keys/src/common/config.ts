import configPackage from '@iteam/config'
import 'dotenv/config'

export interface Config {
  port: number
  keysDatabase: {
    host: string
    user: string
    password: string
    port: number
    database: string
  }
  simpleSign: {
    apiUrl: string
    accessToken: string
    webhookUrl: string
    webhookSecret: string
  }
  alliera: {
    apiUrl: string
    username: string
    password: string
    clientId: string
    pemKey: string
    partnerId: string
    owningInstanceId: string
  }
  /** Check of the Keycloak token core attaches to calls. Off by default. */
  serviceAuth: {
    mode: string
    issuer: string
    jwksUrl: string
    audience: string
    /** Comma-separated `azp` values of exchanged staff tokens. */
    userClients: string
    /** Comma-separated `azp` values of core's own client-credentials tokens. */
    serviceClients: string
  }
}

const config = configPackage({
  defaults: {
    port: 5092,
    keysDatabase: {
      host: 'localhost',
      user: 'sa',
      password: '',
      port: 1438,
      database: 'keys-management',
    },
    simpleSign: {
      apiUrl: '',
      accessToken: '',
      webhookUrl: '',
      webhookSecret: '',
    },
    alliera: {
      apiUrl: '',
      username: '',
      password: '',
      clientId: '',
      pemKey: '',
      partnerId: '',
      owningInstanceId: '',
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
  keysDatabase: config.get('keysDatabase'),
  simpleSign: config.get('simplesign'),
  alliera: config.get('alliera'),
  serviceAuth: config.get('serviceAuth'),
} as Config
