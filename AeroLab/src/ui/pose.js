import { mapPose } from '../engine/pose.js';

const base = new URL('../../vendor/mediapipe/', import.meta.url).href;
let loading = null;

async function load() {
  const check = await fetch(`${base}pose_landmarker_full.task`, { method: 'HEAD' });
  if (!check.ok) throw new Error('The pose model is not installed. Run: sh tools/fetch-pose-model.sh');
  const { FilesetResolver, PoseLandmarker } = await import(`${base}vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${base}wasm`);
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base}pose_landmarker_full.task` }, runningMode: 'IMAGE', numPoses: 1,
  });
}

export async function detectPose(imageUrl, width, height) {
  loading ??= load().catch((err) => { loading = null; throw err; });
  const landmarker = await loading;
  const img = new Image();
  img.src = imageUrl;
  await img.decode();
  return mapPose(landmarker.detect(img).landmarks[0], width, height);
}
