import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'

const FOOTER_LINKS = [
  { label: 'Workspace Home', section: 'Overview' },
  { label: 'Résumé Analysis', section: 'Resume' },
  { label: 'Role Matching', section: 'Jobs' },
  { label: 'Skill Roadmap', section: 'Roadmap' },
  { label: 'Interview Studio', section: 'Interviews' },
]

export default function EditorialFooter({ onNavigate }) {
  const footerRef = useRef(null)
  const [isPaused, setIsPaused] = useState(false)

  useEffect(() => {
    const node = footerRef.current
    if (!node) return undefined

    const onVisibilityChange = (event) => {
      setIsPaused(Boolean(event.skipped))
    }

    node.addEventListener('contentvisibilityautostatechange', onVisibilityChange)

    let observer = null
    if (
      typeof window !== 'undefined' &&
      'IntersectionObserver' in window &&
      !('oncontentvisibilityautostatechange' in node)
    ) {
      observer = new IntersectionObserver(
        (entries) => {
          setIsPaused(!entries[0]?.isIntersecting)
        },
        { rootMargin: '200px' },
      )
      observer.observe(node)
    }

    return () => {
      node.removeEventListener('contentvisibilityautostatechange', onVisibilityChange)
      observer?.disconnect()
    }
  }, [])

  return (
    <footer
      ref={footerRef}
      className="cv6-deferred-footer relative overflow-hidden bg-[#0B0B0B] px-6 pt-16 pb-10 text-white sm:px-10 lg:px-16 lg:pt-20"
    >
      {/* Subtle Spinning Orbital Rings & Cyan Glow */}
      <img
        src="/assets/careerlens/footer-glow.svg"
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="pointer-events-none absolute -bottom-24 left-1/2 w-[1100px] max-w-none -translate-x-1/2 opacity-45"
      />
      <img
        src="/assets/careerlens/orbital-rings.svg"
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        data-paused={isPaused ? 'true' : undefined}
        className="cv6-contour-spin -bottom-72 left-1/2 h-[780px] w-[780px] -translate-x-1/2 opacity-15"
      />

      <div className="relative z-10 mx-auto max-w-7xl">
        <div className="flex flex-col justify-between gap-10 border-b border-white/10 pb-12 lg:flex-row lg:items-end">
          <div className="max-w-lg space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#8AE9FF]">
              CareerLens Intelligence
            </p>
            <h2 className="font-display text-3xl leading-[1.2] text-white sm:text-4xl">
              Step into your next interview with verifiable proof.
            </h2>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate?.('Interviews')}
                className="cv6-btn cv6-btn--cyan px-5 py-2.5 text-sm"
              >
                <span>Open practice studio</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('Resume')}
                className="cv6-btn cv6-btn--ghost-dark px-5 py-2.5 text-sm"
              >
                <span>Review résumé</span>
              </button>
            </div>
          </div>

          <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-7 gap-y-3">
            {FOOTER_LINKS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onNavigate?.(item.section)}
                className="cv6-nav-link text-sm font-medium text-white/75 transition hover:text-white"
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="mt-8 flex flex-col items-start justify-between gap-4 text-xs text-white/45 sm:flex-row sm:items-center">
          <p>CareerLens · Evidence-backed résumé matching, roadmaps & adaptive AI interviews.</p>
          <p className="font-display text-lg tracking-tight text-white/25 sm:text-2xl">
            CareerLens
          </p>
        </div>
      </div>
    </footer>
  )
}
