import configPackage from '@iteam/config'
import dotenv from 'dotenv'
dotenv.config()

export interface Config {
  port: number
  rcoDatabase: {
    host: string
    user: string
    password: string
    port: number
    database: string
  }
  rco: {
    stampUser: string
    lockTimeoutMs: number
  }
  health: {
    rcoDatabase: {
      systemName: string
      minimumMinutesBetweenRequests: number
    }
  }
}

const config = configPackage({
  file: `${__dirname}/../config.json`,
  defaults: {
    port: 5094,
    rcoDatabase: {
      host: '',
      user: '',
      password: '',
      port: 1433,
      database: '',
    },
    rco: {
      stampUser: 'ONECORE',
      lockTimeoutMs: 10000,
    },
    health: {
      rcoDatabase: {
        systemName: 'rco database',
        minimumMinutesBetweenRequests: 1,
      },
    },
  },
})

const settings: Config = {
  port: config.get('port'),
  rcoDatabase: config.get('rcoDatabase'),
  rco: config.get('rco'),
  health: config.get('health'),
}

export default settings
