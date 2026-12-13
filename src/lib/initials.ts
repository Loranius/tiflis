/** Up to two initials for an avatar disc: «Олена Демо» → «ОД». */
export function initialsOf(name: string): string {
  const letters = name
    .replace(/['’ʼ]/g, '')
    .replace(/[«»".()]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase() || '')
    .join('');
  return letters || '?';
}
