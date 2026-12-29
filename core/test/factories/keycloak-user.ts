import { Factory } from 'fishery'
import { KeycloakUser } from '../../src/services/auth-service/keycloak-admin-adapter'

export const KeycloakUserFactory = Factory.define<KeycloakUser>(
  ({ sequence }) => ({
    id: `kc-${sequence}`,
    username: `user${sequence}@x.se`,
    attributes: {},
  })
)
