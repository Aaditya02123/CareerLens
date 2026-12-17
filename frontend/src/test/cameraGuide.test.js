import { expect, it } from 'vitest'
import { insideGuide } from '../hooks/useCameraMonitor'

it('uses the actual guide and object-cover crop for horizontal and vertical offsets', () => {
  const video = { videoWidth: 1280, videoHeight: 720, clientWidth: 320, clientHeight: 180 }
  expect(insideGuide({ x: 35, y: 37, width: 17, height: 31 }, video)).toBe(true)
  expect(insideGuide({ x: 68, y: 56, width: 16, height: 28 }, video)).toBe(false)
  expect(insideGuide({ x: 40, y: 86, width: 20, height: 12 }, video)).toBe(false)
  expect(insideGuide({ x: 40, y: 65, width: 20, height: 30 }, { ...video, videoWidth: 960 })).toBe(false)
})
