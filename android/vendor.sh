#!/usr/bin/env bash
# Downloads the AI libraries and models that are packed into the app, and checks them.
# Keep the versions the same as in js/sources.js.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf vendor && mkdir -p vendor/mediapipe/wasm vendor/ort tmp
npm pack --silent --pack-destination tmp @mediapipe/tasks-vision@0.10.35 onnxruntime-web@1.31.1 # npm checks the packages itself
mkdir -p tmp/mp tmp/ort
tar xzf tmp/mediapipe-*.tgz -C tmp/mp
tar xzf tmp/onnxruntime-web-*.tgz -C tmp/ort
cp tmp/mp/package/vision_bundle.mjs vendor/mediapipe/
cp tmp/mp/package/wasm/vision_wasm_internal.* vendor/mediapipe/wasm/
cp tmp/ort/package/dist/ort.webgpu.min.mjs tmp/ort/package/dist/ort-wasm-simd-threaded.asyncify.{mjs,wasm} vendor/ort/
curl -sSfL -o vendor/efficientdet_lite0.tflite https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite
curl -sSfL -o vendor/yolo26n.onnx https://huggingface.co/onnx-community/yolo26n-ONNX/resolve/a8dc7e14743e1cea8ccd493bd99b4c2827de1acf/onnx/model_fp16.onnx
echo "$(echo jfiUtzK7laWOAnG5PcZYlg== | base64 -d | xxd -p)  vendor/efficientdet_lite0.tflite" | md5sum -c
echo "3d4ed4f51a2a9ed64b9a8703c84441e5151ac8dd8b3a48eeecd3e4362bda8e77  vendor/yolo26n.onnx" | sha256sum -c
# Licences of what is packed
cp tmp/ort/package/LICENSE vendor/ort/ 2>/dev/null || true
rm -rf tmp
du -sh vendor
