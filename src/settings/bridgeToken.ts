/** A pasted token without the spaces and line breaks that came with it. */
export function cleanToken(value: string): string {
  return value.replace(/\s+/g, '');
}
