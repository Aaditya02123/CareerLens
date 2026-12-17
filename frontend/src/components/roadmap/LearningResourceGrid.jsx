import { ArrowUpRight, BookOpen, CodeXml, FileText, GraduationCap, Newspaper, PenLine } from 'lucide-react'

function YouTubeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
      <rect x="1" y="4.5" width="22" height="15" rx="4.5" fill="#ff0033" />
      <path d="M10 8.5v7l6-3.5z" fill="white" />
    </svg>
  )
}

const resourceTypes = {
  official_docs: ['Documentation', BookOpen],
  blog: ['Blog', PenLine],
  article: ['Article', Newspaper],
  youtube: ['YouTube', YouTubeIcon],
  tutorial: ['Tutorial', BookOpen],
  course: ['Course', GraduationCap],
  practice: ['Practice', CodeXml],
}

function ResourceLink({ resource }) {
  const [label, Icon] = resourceTypes[resource.resource_type] ?? ['Resource', FileText]
  return (
    <a
      href={resource.url}
      title={[resource.provider, resource.level].filter(Boolean).join(' · ') || undefined}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex min-w-0 items-center gap-3 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3 text-left transition hover:border-[var(--cl-border-strong)] hover:bg-[var(--cl-card-hover)] hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cl-accent)]"
    >
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--cl-accent-soft)] text-[var(--cl-accent)]">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] font-semibold uppercase leading-4 tracking-wider text-[var(--cl-muted)]">{label}</span>
        <span className="block text-sm font-medium leading-5 text-[var(--cl-text)] [overflow-wrap:anywhere]">{resource.title || 'Learning resource'}</span>
      </span>
      <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-[var(--cl-muted)] group-hover:text-[var(--cl-accent)]" />
      <span className="sr-only">Opens in a new tab</span>
    </a>
  )
}

export default function LearningResourceGrid({ resources }) {
  if (!resources.length) return null

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-2">
      {resources.map(resource => (
        <ResourceLink key={resource.id ?? resource.url} resource={resource} />
      ))}
    </div>
  )
}
