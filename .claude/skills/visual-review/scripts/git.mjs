import { execFileSync } from 'node:child_process'

/** Runs git without a shell, so it behaves the same on Windows, macOS and Linux. */
export function git(args, options = {}) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  })
}

/** File content at a commit, or null when the file doesn't exist there. */
export function show(ref, path) {
  if (git(['ls-tree', '--name-only', ref, '--', path]).trim() === '')
    return null
  return git(['show', `${ref}:${path}`])
}

/** `git grep` that returns [] when nothing matches (git exits with 1). */
export function grep(args) {
  try {
    return git(['grep', ...args])
      .split('\n')
      .filter(Boolean)
  } catch (err) {
    if (err.status === 1) return []
    throw err
  }
}
