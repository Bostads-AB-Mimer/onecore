import { Factory } from 'fishery'
import { GraphUser } from '../../src/adapters/microsoft-graph-adapter'

// An enabled Entra account of an employee (employeeId starts with "YY").
export const GraphUserFactory = Factory.define<GraphUser>(({ sequence }) => ({
  id: `entra-${sequence}`,
  userPrincipalName: `user${sequence}@x.se`,
  accountEnabled: true,
  givenName: `First${sequence}`,
  surname: `Last${sequence}`,
  mail: null,
  employeeId: `YY${sequence}`,
  mobilePhone: null,
  jobTitle: null,
  officeLocation: null,
  managerUpn: null,
}))
