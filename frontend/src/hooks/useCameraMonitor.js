import { useEffect, useState } from 'react'
import bundle from '../../node_modules/@mediapipe/tasks-vision/vision_bundle.cjs?url'
import simdLoader from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url'
import simdBinary from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url'
import scalarLoader from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url'
import scalarBinary from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url'

export function cameraAssets() {
  const absolute = (url) => new URL(url, document.baseURI).href
  return {
    bundle: absolute(bundle),
    models: absolute(import.meta.env.BASE_URL + 'vision/'),
    simd: { wasmLoaderPath: absolute(simdLoader), wasmBinaryPath: absolute(simdBinary) },
    scalar: { wasmLoaderPath: absolute(scalarLoader), wasmBinaryPath: absolute(scalarBinary) },
  }
}

export function insideGuide(box, video) {
  if (!box || !video?.videoWidth || !video.clientWidth) return false
  // Match the centered object-cover crop and the 7rem by 8rem overlay.
  const scale = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight)
  const dx = Math.abs((box.x + box.width / 2 - 50) / 100) * video.videoWidth * scale
  const dy = Math.abs((box.y + box.height / 2 - 50) / 100) * video.videoHeight * scale
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  return dx <= 3.5 * rem && dy <= 4 * rem
}

export function confirmedPhone(history, objects, faces) {
  const phone = objects?.find(item => {
    if (item.label !== 'cell phone' || item.score < 0.55 || !(item.aspect >= 1.25 && item.aspect <= 3.1)) return false
    const nearChin = faces.some(face =>
      Math.abs(item.x - face.x - face.width / 2) <= face.width * 0.65 &&
      item.y >= face.y + face.height * 0.5 && item.y <= face.y + face.height * 1.5)
    return !nearChin || item.score >= 0.85
  })
  history.push(phone)
  if (history.length > 8) history.shift()
  if (!phone) return false
  const consistent = history.filter(hit => hit && Math.hypot(hit.x - phone.x, hit.y - phone.y) < 12)
  return consistent.length >= 4 && new Set(consistent.map(hit => hit.view)).size >= 2 &&
    consistent.some(hit => hit.score >= 0.7)
}

export function useCameraMonitor(videoRef, enabled) {
  const [result, setResult] = useState(null)
  const supported = typeof Worker !== 'undefined' && typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined'
  useEffect(() => {
    if (!enabled || !supported) return
    const worker = new Worker(new URL('./cameraWorker.js', import.meta.url))
    let timer
    let stopped = false
    const history = []
    const phones = []
    let phoneActive = false
    let consecutiveFaces = 0
    const fail = () => {
      stopped = true
      clearTimeout(timer)
      worker.terminate()
      setResult({ unavailable: true })
    }

    async function sample() {
      const video = videoRef.current
      if (video?.srcObject?.getVideoTracks().some((track) => track.readyState === 'ended' || track.muted)) {
        phones.length = 0
        phoneActive = false
        setResult({ count: 0, aligned: false })
        timer = setTimeout(sample, 250)
        return
      }
      if (!video || video.readyState < 2 || !video.videoWidth) {
        timer = setTimeout(sample, 250)
        return
      }
      try {
        const frame = await createImageBitmap(video)
        if (stopped) frame.close()
        else worker.postMessage({ frame }, [frame])
      } catch {
        fail()
      }
    }

    worker.onerror = fail
    worker.onmessage = ({ data }) => {
      if (data.error) return fail()
      if (data.ready) return void sample()
      const { boxes, objects } = data
      // Keep a single incident active across brief misses between views.
      if (confirmedPhone(phones, objects, boxes)) phoneActive = true
      else if (!phones.some(Boolean)) phoneActive = false
      const label = objects?.find(item => item.label !== 'cell phone' && item.score >= 0.65)?.label || ''
      history.push(label)
      if (history.length > 6) history.shift()
      consecutiveFaces = boxes.length > 1 ? consecutiveFaces + 1 : 0
      setResult({
        count: boxes.length > 1 && consecutiveFaces < 2 ? 1 : boxes.length,
        aligned: insideGuide(boxes[0], videoRef.current),
        object: phoneActive
          ? 'cell phone'
          : history.find((item) => item && history.indexOf(item) !== history.lastIndexOf(item)) || '',
      })
      timer = setTimeout(sample, 350)
    }
    worker.postMessage(cameraAssets())
    return () => {
      stopped = true
      clearTimeout(timer)
      worker.terminate()
    }
  }, [enabled, supported, videoRef])
  if (!enabled) return null
  return supported ? result : { unavailable: true }
}
