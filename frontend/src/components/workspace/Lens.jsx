import { motion, useReducedMotion } from 'motion/react'

// Each ray returns to its starting point. The amplitude envelope vanishes at both ends.
const rays = Array.from({length: 29}, (_,i) => {
  const a = i / 28
  const y = 125 + (a - .5) * 256
  return 'M-10 '+y+' C140 '+y+' 165 '+(280-y)+' 302 125 S475 '+(y-60)+' 630 '+y
})

export default function Lens() {
  const reduced = useReducedMotion()
  return <svg className="studio-lens" viewBox="0 0 600 250" preserveAspectRatio="none" aria-hidden="true">
    {rays.map((d,i) => <motion.path key={i} d={d} fill="none" stroke="currentColor" strokeWidth=".95"
      opacity={.4+.5*Math.sin(Math.PI*i/28)}
      initial={false} animate={{y: reduced ? 0 : [0,Math.sin(i*.27)*32,-Math.sin(i*.27)*10,0]}}
      transition={{duration:2.6,delay:i*.023,ease:'easeInOut'}}/>)}
    <motion.circle cx="302" cy="125" r="6" fill="white" initial={false}
      animate={{scale:reduced ? 1 : [1,1.6,.8,1]}} transition={{duration:1.6,delay:1.6}}/>
  </svg>
}
