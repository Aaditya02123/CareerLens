import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRight, CheckCircle2, FileSearch, Layers, Mic } from 'lucide-react'
import ChakraWaveBars from './ChakraWaveBars'

const STEPS = [
  {
    id: 'resume',
    section: 'Resume',
    cta: 'Open Résumé Workspace',
    title: 'Ground every skill in résumé proof',
    body: 'Upload your PDF or DOCX once. CareerLens extracts structured projects, education, and categorized skills so you verify every fact before matching roles.',
    badge: 'Structured Extraction',
    icon: FileSearch,
    highlights: [
      'Line-by-line skill & experience verification',
      'Zero hallucinated claims — edit before matching',
      'Instant readiness for hybrid semantic scoring',
    ],
  },
  {
    id: 'jobs',
    section: 'Jobs',
    cta: 'Compare Target Roles',
    title: 'Inspect hybrid role matches side-by-side',
    body: 'Stop guessing why a role fits. Compare job requirements directly against supporting evidence from your résumé and pinpoint missing skills in seconds.',
    badge: 'Hybrid Matching',
    icon: Layers,
    highlights: [
      'Matched vs. missing required skills at a glance',
      'Supporting résumé excerpts for every requirement',
      'One-click transition into focused roadmap sprints',
    ],
  },
  {
    id: 'interviews',
    section: 'Interviews',
    cta: 'Launch Practice Room',
    title: 'Practice in a live voice & rubric room',
    body: 'Choose typed or spoken mode with zero forced camera prompts. Answer résumé-grounded questions and inspect detailed competency scorecards immediately.',
    badge: 'Adaptive Interview',
    icon: Mic,
    highlights: [
      'Type answers first or switch to live voice anytime',
      'Demonstrated vs. missed nuance rubric breakdown',
      'Model answer coaching & follow-up retry loops',
    ],
  },
]

export default function ChakraFeatureStepper({ onNavigate }) {
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % STEPS.length)
    }, 5500)
    return () => window.clearInterval(timer)
  }, [activeIndex])

  const active = STEPS[activeIndex]
  const ActiveIcon = active.icon

  return (
    <section className="overflow-hidden rounded-3xl border border-[var(--cl-border)] bg-[var(--cl-surface)] shadow-[var(--shadow-soft)]">
      <div className="grid lg:grid-cols-12">
        {/* Left Column: Chakra V6 Step Accordion with Auto-Advancing Progress Line */}
        <div className="flex flex-col justify-between bg-[var(--cl-bg-elevated)] p-6 sm:p-10 lg:col-span-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--cl-muted)]">
              How CareerLens Works
            </p>
            <h2 className="font-display mt-2 text-3xl leading-[1.18] text-[var(--cl-text)] sm:text-4xl">
              From résumé proof to interview readiness.
            </h2>
          </div>

          <div className="mt-8 space-y-6">
            {STEPS.map((step, idx) => {
              const isActive = idx === activeIndex
              return (
                <div key={step.id} className="w-full">
                  <button
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-expanded={isActive}
                    className="w-full text-left"
                  >
                    <h3
                      className={[
                        'font-display text-xl transition-colors duration-300 sm:text-2xl',
                        isActive ? 'text-[var(--cl-text)]' : 'text-[var(--cl-faint)] hover:text-[var(--cl-muted)]',
                      ].join(' ')}
                    >
                      {step.title}
                    </h3>
                  </button>

                  <div className="cv6-step-body" data-open={isActive ? 'true' : 'false'}>
                    <div>
                      <p className="pt-3 text-sm leading-relaxed text-[var(--cl-muted)]">
                        {step.body}
                      </p>
                    </div>
                  </div>

                  {/* Chakra V6 Step Progress Rule */}
                  <div className="relative mt-5 h-[2px] w-full overflow-hidden bg-[var(--cl-border)]">
                    {isActive && (
                      <div
                        key={`fill-${activeIndex}`}
                        className="cv6-step-fill absolute inset-y-0 left-0 bg-[var(--cl-text)]"
                      />
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Right Column: Glowing Cyan Field with Animated Visual Panel */}
        <div className="cv6-cyan-field relative flex min-h-[380px] items-center justify-center p-6 sm:p-10 lg:col-span-6">
          <img
            src="/assets/chakra/contours.svg"
            alt=""
            aria-hidden="true"
            className="cv6-contour-spin h-[640px] w-[640px] opacity-35"
          />

          <AnimatePresence mode="wait">
            <motion.div
              key={active.id}
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.98 }}
              transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-md rounded-2xl border border-black/10 bg-white/95 p-6 text-[#05070F] shadow-[0_20px_50px_-18px_rgba(0,0,0,0.22)] backdrop-blur-md"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#0B0B0B] text-[#8AE9FF]">
                    <ActiveIcon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-black/55">
                      Step 0{activeIndex + 1}
                    </p>
                    <p className="font-display text-base text-black">{active.badge}</p>
                  </div>
                </div>

                {active.id === 'interviews' && (
                  <div className="rounded-lg bg-[#0B0B0B] px-2.5 py-1.5">
                    <ChakraWaveBars bars={5} color="#8AE9FF" />
                  </div>
                )}
              </div>

              <ul className="mt-5 space-y-2.5">
                {active.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 rounded-xl border border-black/5 bg-[#F6F8FA] px-3.5 py-2.5 text-xs font-medium text-[#141419]"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0D8939]"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => onNavigate?.(active.section)}
                  className="cv6-btn cv6-btn--dark w-full py-2.5 text-xs"
                >
                  <span>{active.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  )
}
