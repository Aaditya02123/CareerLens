import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Mic, Radio, ShieldCheck, Sparkles } from 'lucide-react'
import ChakraWaveBars from './ChakraWaveBars'

const DIALOGUE_SCENES = [
  {
    prompt: 'Walk me through how you structured PostgreSQL indexing in your backend project.',
    reply: 'We added composite B-tree indexes on session_id and created_at, cutting p95 query latency.',
    tag: 'Evidence Grounded',
    competency: 'Backend Architecture',
  },
  {
    prompt: 'Which required skill gap should you close first before applying to Backend roles?',
    reply: 'Containerized CI/CD with Docker — mapped to a 6-hour focused learning sprint.',
    tag: 'Roadmap Active',
    competency: 'Skill Gap Analysis',
  },
  {
    prompt: 'How did you validate resume claims against role criteria without guesswork?',
    reply: 'Hybrid semantic matching pairs every job requirement directly with supporting resume lines.',
    tag: 'Rubric Verified',
    competency: 'Role Intelligence',
  },
]

export default function ChakraHeroStage() {
  const [sceneIndex, setSceneIndex] = useState(0)
  const [typedLength, setTypedLength] = useState(0)

  const scene = DIALOGUE_SCENES[sceneIndex]

  useEffect(() => {
    setTypedLength(0)
    const fullLength = scene.prompt.length
    let current = 0

    const typeTimer = window.setInterval(() => {
      current += 2
      if (current >= fullLength) {
        setTypedLength(fullLength)
        window.clearInterval(typeTimer)
      } else {
        setTypedLength(current)
      }
    }, 34)

    const nextTimer = window.setTimeout(() => {
      setSceneIndex((prev) => (prev + 1) % DIALOGUE_SCENES.length)
    }, 5800)

    return () => {
      window.clearInterval(typeTimer)
      window.clearTimeout(nextTimer)
    }
  }, [sceneIndex, scene.prompt.length])

  const displayedPrompt = scene.prompt.slice(0, typedLength)
  const showReply = typedLength >= scene.prompt.length

  return (
    <div
      className="relative mx-auto w-full max-w-[540px] py-4 select-none"
      aria-hidden="true"
    >
      {/* Back Layer: Pale Cyan Contour Field (Exact Chakra V6 hero__role aesthetic) */}
      <div className="cv6-cyan-field relative h-[240px] w-[82%] ml-auto rounded-2xl shadow-sm">
        <img
          src="/assets/chakra/contours.svg"
          alt=""
          className="cv6-contour-spin -top-24 -right-24 h-[420px] w-[420px] opacity-40"
        />
        <img
          src="/assets/chakra/role-rings.svg"
          alt=""
          className="pointer-events-none absolute -bottom-10 -left-10 w-[340px] opacity-65"
        />
      </div>

      {/* Mid Layer: Obsidian VoicePanel Console (#070707 / #060606) */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 -mt-36 ml-auto w-[86%] overflow-hidden rounded-2xl border border-white/15 bg-[#070707] text-white shadow-[0_24px_60px_-20px_rgba(0,0,0,0.65)]"
      >
        {/* Console Chrome Bar */}
        <div className="flex items-center justify-between border-b border-[#333333] bg-[#060606] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#146711]/35 px-2.5 py-0.5 text-[10px] font-medium text-[#20D761]">
              <Radio className="h-2.5 w-2.5" />
              Live Session
            </span>
            <span className="text-[11px] text-white/55">{scene.competency}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="rounded border border-[#FF516B]/35 px-2 py-0.5 text-[10px] font-semibold text-[#FF516B]">
              End
            </span>
            <span className="rounded bg-[#8AE9FF] px-2.5 py-0.5 text-[10px] font-bold text-[#0D0D0D]">
              Submit
            </span>
          </div>
        </div>

        {/* Console Body with Wavebars */}
        <div className="flex items-center justify-between gap-4 px-4 py-5">
          <div className="space-y-1">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8AE9FF]">
              Voice & Typed Signal
            </p>
            <p className="font-display text-base text-white">
              Adaptive CareerLens Interviewer
            </p>
          </div>
          <div className="flex h-12 w-24 items-center justify-center rounded-xl border border-white/10 bg-[#141419]">
            <ChakraWaveBars bars={7} color="#8AE9FF" />
          </div>
        </div>
      </motion.div>

      {/* Front Layer: Floating White Dialogue & Typewriter Card (Exact Chakra V6 .cv6-chat) */}
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="cv6-float relative z-20 -mt-10 w-[80%] rounded-2xl border border-black/10 bg-white p-4 text-[#05070F] shadow-[0_14px_38px_-10px_rgba(0,0,0,0.22)]"
      >
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-black">
            <Sparkles className="h-3.5 w-3.5 text-[#05070F]" />
            <span className="font-display text-xs">CareerLens</span>
          </span>
          <span className="rounded-full bg-[#DEF9E7] px-2.5 py-0.5 text-[10px] font-semibold text-[#0D8939]">
            {scene.tag}
          </span>
        </div>

        <p className="mt-2.5 min-h-[2.6rem] text-xs leading-relaxed text-[#141419]">
          {displayedPrompt}
          {!showReply && <span className="cv6-caret" />}
        </p>

        <motion.div
          key={sceneIndex}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: showReply ? 1 : 0, y: showReply ? 0 : 6 }}
          transition={{ duration: 0.32 }}
          className="mt-3 ml-auto max-w-[90%] rounded-xl bg-[#8AE9FF] px-3 py-2 text-[11px] font-medium leading-snug text-black"
        >
          {scene.reply}
        </motion.div>

        <div className="mt-3 flex items-center justify-between rounded-lg border border-black/10 bg-black/[0.04] px-3 py-1.5 text-[11px] text-black/70">
          <span className="inline-flex items-center gap-1.5">
            <Mic className="h-3 w-3 text-black" />
            <span>Listening or type your answer...</span>
          </span>
          <ShieldCheck className="h-3.5 w-3.5 text-[#0D8939]" />
        </div>
      </motion.div>
    </div>
  )
}
