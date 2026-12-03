import configPackage from '@iteam/config'
import dotenv from 'dotenv'
import ms from 'ms'

dotenv.config()

interface Account {
  userName: string
  salt: string
  hash: string
}

export interface HealthCheck {
  systemName: string
  minimumMinutesBetweenRequests: number
}

export interface Config {
  port: number
  tenantsLeasesService: {
    url: string
  }
  propertyInfoService: {
    url: string
  }
  contactsService: {
    url: string
  }
  documentsService: {
    url: string
  }
  communicationService: {
    url: string
  }
  workOrderService: {
    url: string
  }
  minaSidor: {
    url: string
  }
  propertyBaseService: {
    url: string
  }
  economyService: {
    url: string
  }
  exportRentalInvoiceAccounting: {
    companyIds: string[]
  }
  inspectionService: {
    url: string
  }
  keysService: {
    url: string
  }
  fileStorageService: {
    url: string
  }
  auth: {
    secret: string
    expiresIn: ms.StringValue | number
    maxFailedLoginAttempts: number
    testAccount: Account
    keycloak: {
      url: string
      realm: string
      clientId: string
      clientSecret: string
      /**
       * Tokens core attaches to service calls. Off while clientId is empty.
       * clientId/clientSecret: core's own client-credentials client, kept
       * apart from the login client above.
       */
      serviceTokens: {
        clientId: string
        clientSecret: string
        /** The services' shared audience client. */
        audience: string
        /** Optional client scope on the login client that adds `audience`. */
        scope: string
        /** Exchange staff tokens for service tokens (else core's own token). */
        exchangeEnabled: boolean
      }
    }
  }
  microsoftGraph: {
    tenantId: string
    clientId: string
    clientSecret: string
  }
  emailAddresses: {
    leasing: string
    tenantDefault: string
    economy: string
    bosociala: string
    dev: string
    xpandSync: string
  }
  homeInsurance: {
    sftp: {
      host: string
      port: number
      username: string
      password: string
      directory: string
    }
  }
  scanner: {
    allowedIps: string[]
    errorNotificationEmail: string
  }
  infobip: {
    // Shared secret core validates on the public SMS delivery-report webhook
    // (/webhooks/infobip-sms). Same value communication embeds in the SMS send.
    webhookToken: string
  }
  health: {
    contacts: HealthCheck
    leasing: HealthCheck
    propertyBase: HealthCheck
    propertyManagement: HealthCheck
    communication: HealthCheck
    workOrder: HealthCheck
    keys: HealthCheck
    fileStorage: HealthCheck
    inspection: HealthCheck
  }
}

const config = configPackage({
  file: `${__dirname}/../config.json`,
  defaults: {
    port: 5010,
    tenantsLeasesService: {
      url: 'http://localhost:5020',
    },
    propertyInfoService: {
      url: 'http://localhost:5030',
    },
    contactsService: {
      url: 'http://localhost:5093',
    },
    documentsService: {
      url: 'https://mim-shared-apim-apim01-t.azure-api.net/document',
    },
    communicationService: {
      url: 'http://localhost:5040',
    },
    workOrderService: {
      url: 'http://localhost:5070',
    },
    minaSidor: {
      url: 'https://test.mimer.nu/',
    },
    propertyBaseService: {
      url: 'http://localhost:5050',
    },
    economyService: {
      url: 'http://localhost:5080',
    },
    exportRentalInvoiceAccounting: {
      companyIds: ['001'],
    },
    inspectionService: {
      url: 'http://localhost:5090',
    },
    keysService: {
      url: 'http://localhost:5092',
    },
    fileStorageService: {
      url: 'http://localhost:5091',
    },
    auth: {
      secret: 'very secret. replace this',
      expiresIn: '3h', // format allowed by https://github.com/zeit/ms
      maxFailedLoginAttempts: 3,
      keycloak: {
        url: 'http://localhost:8080/auth',
        realm: 'onecore-test',
        clientId: 'onecore-test',
        clientSecret: 'your-client-secret',
        serviceTokens: {
          clientId: '',
          clientSecret: '',
          audience: '',
          scope: '',
          exchangeEnabled: false,
        },
      },
    },
    microsoftGraph: {
      tenantId: '',
      clientId: '',
      clientSecret: '',
    },
    emailAddresses: {
      leasing: '',
      tenantDefault: '',
      economy: '',
      bosociala: '',
      xpandSync: '',
    },
    homeInsurance: {
      sftp: {
        host: '',
        port: 22,
        username: '',
        password: '',
        directory: '',
      },
    },
    scanner: {
      allowedIps: [],
      errorNotificationEmail: '',
    },
    infobip: {
      webhookToken: '',
    },
    health: {
      contacts: {
        systemName: 'contacts',
        minimumMinutesBetweenRequests: 1,
      },
      leasing: {
        systemName: 'leasing',
        minimumMinutesBetweenRequests: 1,
      },
      propertyBase: {
        systemName: '@onecore/property',
        minimumMinutesBetweenRequests: 1,
      },
      propertyManagement: {
        systemName: 'property-management',
        minimumMinutesBetweenRequests: 1,
      },
      communication: {
        systemName: 'communication',
        minimumMinutesBetweenRequests: 1,
      },
      workOrder: {
        systemName: 'work-order',
        minimumMinutesBetweenRequests: 1,
      },
      economy: {
        systemName: 'economy',
        minimumMinutesBetweenRequests: 1,
      },
      inspection: {
        systemName: 'inspection',
        minimumMinutesBetweenRequests: 1,
      },
      fileStorage: {
        systemName: 'file-storage',
        minimumMinutesBetweenRequests: 1,
      },
      keys: {
        systemName: 'keys',
        minimumMinutesBetweenRequests: 1,
      },
    },
  },
})

export default {
  port: config.get('port'),
  contactsService: config.get('contactsService'),
  tenantsLeasesService: config.get('tenantsLeasesService'),
  propertyInfoService: config.get('propertyInfoService'),
  documentsService: config.get('documentsService'),
  communicationService: config.get('communicationService'),
  workOrderService: config.get('workOrderService'),
  economyService: config.get('economyService'),
  exportRentalInvoiceAccounting: config.get('exportRentalInvoiceAccounting'),
  inspectionService: config.get('inspectionService'),
  minaSidor: config.get('minaSidor'),
  emailAddresses: config.get('emailAddresses'),
  auth: config.get('auth'),
  microsoftGraph: config.get('microsoftGraph'),
  health: config.get('health'),
  propertyBaseService: config.get('propertyBaseService'),
  keysService: config.get('keysService'),
  fileStorageService: config.get('fileStorageService'),
  scanner: config.get('scanner'),
  homeInsurance: config.get('homeInsurance'),
  infobip: config.get('infobip'),
} as Config
