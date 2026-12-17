import { useState } from 'react'

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={index}>{part.slice(2, -2)}</strong>
      : part,
  )
}

function descriptionBlocks(text) {
  const blocks = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const heading = line.match(/^#{1,6}\s+(.+?)#*$/) ||
      line.match(/^\*\*([^*]{1,85})\*\*:?$/) ||
      line.match(/^(about (?:us|the (?:company|role))|company description|job description|qualifications?|(?:key )?responsibilities|requirements|skills|benefits|additional information|what you.ll do|what we offer):?$/i)
    if (heading) {
      blocks.push({ title: heading[1].replaceAll('**', '').replace(/:$/, ''), lines: [] })
    } else {
      if (!blocks.length) blocks.push({ lines: [] })
      blocks.at(-1).lines.push(line)
    }
  }
  return blocks
}

export default function JobDescription({ job }) {
  const [full, setFull] = useState(false)
  const text = job.description || ''
  const blocks = descriptionBlocks(text)
  const long = text.length > 800 || blocks.length > 3
  const main = blocks.find(block => /^(job description|responsibilities|about the role|what you.ll do)$/i.test(block.title))
  const preview = main || blocks[0]
  return (
    <section className="min-w-0 rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5">
      <p className="text-xs font-semibold uppercase tracking-widest text-[var(--cl-muted)]">{job.company || 'Employer'}</p>
      <h3 className="font-display mt-1 text-2xl text-[var(--cl-text)]">Job description</h3>
      <div className="mt-4 space-y-4 border-t border-[var(--cl-border)] pt-4 text-sm leading-6 [overflow-wrap:anywhere]">
        {!text && <p>The employer did not provide a description.</p>}
        {(long && !full ? [preview] : blocks).filter(Boolean).map(({ title, lines }, index) => (
          <div key={index} className="space-y-2">
            {title && title.toLowerCase() !== 'job description' &&
              <h4 className="text-base font-bold text-[var(--cl-text)]">{title}</h4>}
            <div className={long && !full ? 'line-clamp-[10]' : 'space-y-2'}>
              {lines.map((line, n) => /^[*•-]\s+/.test(line)
                ? <p key={n} className="pl-4 -indent-4">• {inline(line.slice(2))}</p>
                : <p key={n}>{inline(line)}</p>)}
            </div>
          </div>
        ))}
      </div>
      {long && <button type="button" aria-expanded={full} className="mt-4 text-sm font-semibold text-[var(--cl-accent)] underline underline-offset-4"
        onClick={() => setFull(!full)}>{full ? 'Show summary' : 'Read full job description'}</button>}
    </section>
  )
}
