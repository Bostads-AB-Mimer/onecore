// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { linearService } from './linearService'

const feedback = {
  title: 'Broken link',
  description: 'The link on the tenant page leads nowhere',
  categoryLabelId: 'label-1',
}

describe('linearService.createErrand', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('posts to the route as core registers it, without a path prefix', async () => {
    // Arrange
    const issue = {
      id: '1',
      identifier: 'MIM-1',
      title: 'Broken link',
      url: '',
    }
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ content: issue }))

    // Act
    const result = await linearService.createErrand(feedback)

    // Assert
    expect(result).toEqual(issue)
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:5010/createLinearErrand',
      expect.objectContaining({ method: 'POST' })
    )
  })
})
