/**
 * Escapes the SQL Server LIKE metacharacters (%, _, [ and the escape
 * character \) so user input matches literally. Use it with
 * `LIKE ? ESCAPE '\'` and add any wildcards after escaping.
 */
export const escapeLike = (value: string): string =>
  value.replace(/[\\%_[]/g, (char) => `\\${char}`)
