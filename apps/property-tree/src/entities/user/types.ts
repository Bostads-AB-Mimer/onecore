export type User = {
  id: string
  name: string
  email: string
  // Xpand employee id (e.g. "YY2333") from the Keycloak employeeId token
  // claim. Not the same as signature below.
  // Absent until the token mapper is configured for the realm (MIM-1851).
  employeeId?: string
  // What the user signs notes with, resolved by core: the signature user
  // attribute, otherwise abbreviated from the name. Absent when neither exists.
  signature?: string
  // Realm roles, flattened from realm_access by useUser.
  roles: string[]
  // Keycloak realm roles, as core forwards them from the token in
  // GET /auth/profile (core/src/middlewares/keycloak-auth.ts).
  realm_access?: { roles?: string[] }
}
