export function middleEllipsis(text: string, maxLength = 30): string {
  if (!text || text.length <= maxLength) return text;
  const keep = Math.max(4, Math.floor((maxLength - 3) / 2));
  return `${text.slice(0, keep)}...${text.slice(text.length - keep)}`;
}
