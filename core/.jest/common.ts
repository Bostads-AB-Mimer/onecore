jest.mock('@onecore/utilities', () => {
  const axios = jest.requireActual('axios')
  const {
    errorName,
    errorMessage,
    redactedMessage,
    loggingStorage,
    isKeySetUnavailable,
    SERVICE_AUTH_HEADER,
    SERVICE_AUTH_REJECTED,
    isServiceAuthExemptPath,
  } = jest.requireActual('@onecore/utilities')
  return {
    errorName,
    errorMessage,
    redactedMessage,
    loggingStorage,
    isKeySetUnavailable,
    SERVICE_AUTH_HEADER,
    SERVICE_AUTH_REJECTED,
    isServiceAuthExemptPath,
    logger: {
      info: () => {
        return
      },
      error: () => {
        return
      },
      warn: () => {
        return
      },
      debug: () => {
        return
      },
      warn: () => {
        return
      },
    },
    // Use axios.create() to get a fresh instance without interceptors
    loggedAxios: axios,
    axiosTypes: axios,
    generateRouteMetadata: jest.fn(),
    makeSuccessResponseBody: <T>(content: T, metadata: object) => ({
      content,
      ...metadata,
    }),
  }
})
