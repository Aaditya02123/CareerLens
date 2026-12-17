import { expect, it } from 'vitest'
import { confirmedPhone, insideGuide } from '../hooks/useCameraMonitor'

it('uses the actual guide and object-cover crop for horizontal and vertical offsets', () => {
  const video = { videoWidth: 1280, videoHeight: 720, clientWidth: 320, clientHeight: 180 }
  expect(insideGuide({ x: 35, y: 37, width: 17, height: 31 }, video)).toBe(true)
  expect(insideGuide({ x: 68, y: 56, width: 16, height: 28 }, video)).toBe(false)
  expect(insideGuide({ x: 40, y: 86, width: 20, height: 12 }, video)).toBe(false)
  expect(insideGuide({ x: 40, y: 65, width: 20, height: 30 }, { ...video, videoWidth: 960 })).toBe(false)
})

it('requires a sustained phone shape across views and discounts a hand at the chin', () => {
  const faces = [{ x: 40, y: 20, width: 20, height: 40 }]
  const sequence = (x, score, aspect = 2, views = 3) => {
    const history = []
    return Array.from({ length: 8 }, (_, i) => confirmedPhone(history, [
      { label: 'cell phone', score, aspect, view: i % views, x, y: 60 },
    ], faces))
  }
  expect(sequence(50, 0.78)).not.toContain(true)
  expect(sequence(22, 0.9, 1)).not.toContain(true)
  expect(sequence(22, 0.9, 2, 1)).not.toContain(true)
  expect(sequence(22, 0.78).indexOf(true)).toBe(3)
  expect(sequence(50, 0.92).indexOf(true)).toBe(3)
})
