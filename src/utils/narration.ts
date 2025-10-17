export function accumulateNarration(prev: string, chunk: string) {
  const combined = (prev || '') + (chunk || '');
  // 按中文/英文句号、问号、叹号、换行断句
  const parts = combined.split(/(?<=[。？！.!?])|\n/).filter(Boolean);
  const buffer = /[。？！.!?]$/.test(combined) || combined.endsWith('\n') ? '' : (parts.pop() || '');
  return { sentences: parts, buffer };
}
