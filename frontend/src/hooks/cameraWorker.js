// Classic worker so MediaPipe can import its WASM loader off the UI thread.
let faceDetector
let objectDetector

async function initialize({ bundle, simd, scalar, models }) {
  self.exports = {}
  self.importScripts(bundle)
  const { FilesetResolver, FaceDetector, ObjectDetector } = self.exports
  const files = await FilesetResolver.isSimdSupported() ? simd : scalar
  faceDetector = await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: models + 'face.tflite' },
    minDetectionConfidence: 0.55,
  })
  self.postMessage({ ready: true })
  objectDetector = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: models + 'objects.tflite' },
    categoryAllowlist: ['cell phone', 'laptop', 'book', 'tv'],
    scoreThreshold: 0.25,
  })
}

// Alternate views instead of running three inferences on every frame.
// The square crop improves small upright phones, rotation covers landscape grips.
let view = 0
const canvas = new OffscreenCanvas(1, 1)
function scanObjects(frame) {
  const index = view++ % 3
  const size = Math.min(frame.width, frame.height)
  const width = index === 1 ? size : frame.width
  const height = frame.height
  const rotate = index === 2
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  if (rotate) ctx.rotate(-Math.PI / 2)
  // Match the mirrored candidate preview.
  ctx.scale(-1, 1)
  const offset = index === 1 ? (frame.width - size) / 7 : 0
  ctx.translate(-frame.width / 2 - offset, -height / 2)
  ctx.drawImage(frame, 0, 0)
  const inverse = ctx.getTransform().inverse()
  const sample = canvas.transferToImageBitmap()
  try {
    return objectDetector.detect(sample).detections.map(({ categories, boundingBox: box }) => {
      // Undo mirroring, rotation and cropping before comparing to face boxes.
      const center = inverse.transformPoint({
        x: box.originX + box.width / 2, y: box.originY + box.height / 2,
      })
      return {
        label: categories[0].categoryName, score: categories[0].score, view: index,
        x: 100 * center.x / frame.width, y: 100 * center.y / frame.height,
        aspect: Math.max(box.width, box.height) / Math.min(box.width, box.height),
      }
    })
  } finally {
    sample.close()
  }
}

self.onmessage = async ({ data }) => {
  const { frame } = data
  try {
    if (!frame) {
      await initialize(data)
      return
    }
    const boxes = faceDetector.detect(frame).detections.map(({ boundingBox: box }) => ({
      x: 100 * box.originX / frame.width,
      y: 100 * box.originY / frame.height,
      width: 100 * box.width / frame.width,
      height: 100 * box.height / frame.height,
    }))
    const objects = objectDetector ? scanObjects(frame) : null
    self.postMessage({ boxes, objects })
  } catch (error) {
    self.postMessage({ error: String(error) })
  } finally {
    frame?.close()
  }
}
