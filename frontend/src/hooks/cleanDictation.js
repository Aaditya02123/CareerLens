// Clean speech only. Preserve negations, ordinary words and edits.
export function cleanDictation(text, final = false) {
  const cleaned = (text || '')
    .replace(/(^|\s)(?:u+h+|u+m+|e+rm+|h+m+)(?=[\s,.!?]|$)[,.!?]*/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (!final || !cleaned) return cleaned
  const sentence = cleaned.replace(/^i\b/, 'I')
  return /\s/.test(sentence) && /[a-z0-9]$/i.test(sentence) ? sentence + '.' : sentence
}
