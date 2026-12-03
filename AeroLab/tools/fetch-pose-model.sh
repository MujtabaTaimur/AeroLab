#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
VERSION=1.2.3
INTEGRITY="sxJyfhbN+EamexhaaCmUlw7v8vWWMum7VDsORe6d4c8Dk/xlI4qiIgoSw9cE9hpvYhVRRVLIA8y605FbqWkNeQ=="
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fSL -o "$TMP/pkg.tgz" "https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-$VERSION.tgz"
GOT=$(openssl dgst -sha512 -binary "$TMP/pkg.tgz" | openssl base64 -A)
[ "$GOT" = "$INTEGRITY" ] || { echo "Checksum mismatch for the library; nothing installed." >&2; exit 1; }
mkdir "$TMP/x"
tar -xzf "$TMP/pkg.tgz" -C "$TMP/x"
curl -fSL -o "$TMP/model.task" "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task"
rm -rf vendor/mediapipe
mkdir -p vendor/mediapipe
cp "$TMP/x/package/vision_bundle.mjs" vendor/mediapipe/
cp -R "$TMP/x/package/wasm" vendor/mediapipe/wasm
cp "$TMP/model.task" vendor/mediapipe/pose_landmarker_full.task
echo "Installed. Model SHA-256: $(shasum -a 256 vendor/mediapipe/pose_landmarker_full.task | cut -d' ' -f1)"
