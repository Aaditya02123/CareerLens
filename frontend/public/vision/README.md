# Local camera models

The interview worker loads these Google MediaPipe model files on demand. Retain the matching filenames when updating them.

- [BlazeFace short range, float16 v1](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite) as `face.tflite`
- [EfficientDet Lite2, float32 v1](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float32/1/efficientdet_lite2.tflite) as `objects.tflite`

The runtime and WebAssembly files come from the pinned MediaPipe Tasks Vision npm package. The production server must serve worker scripts as JavaScript and WASM files as application/wasm.
