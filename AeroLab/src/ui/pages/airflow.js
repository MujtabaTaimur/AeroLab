import { h, card, badge, download } from '../dom.js';
import { blockFlow, removeShake, toGrey } from '../../engine/flow.js';

const W = 320;
let stopCurrent = () => {};
window.addEventListener('hashchange', () => stopCurrent());

export function airflowPage() {
  stopCurrent();
  const options = { mode: 'motion', gain: 3, threshold: 0.15, shake: false, colour: false };
  const video = h('video', { muted: true, playsinline: true, loop: true, controls: true, hidden: true });
  const view = h('canvas', { class: 'flow', width: W, height: 240, role: 'img', 'aria-label': 'Camera picture with motion overlay' });
  const work = h('canvas', { width: W, height: 240 });
  const status = h('p', { class: 'muted', role: 'status' }, 'Choose a source.');
  const devices = h('select', { 'aria-label': 'Camera', hidden: true, onchange: (e) => openCamera(e.target.value) });
  let stream = null, timer = null, previous = null, reference = null, draw = null, run = 0;

  function stop() {
    run++;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null; draw = null; previous = reference = null;
    video.pause(); video.removeAttribute('src'); video.srcObject = null; video.hidden = true;
  }
  stopCurrent = stop;

  const heat = (t) => `hsl(${Math.round(240 * (1 - Math.min(1, t)))} 90% 55%)`;

  function process(height) {
    if (view.height !== height) { view.height = work.height = height; previous = reference = null; }
    const ctx = work.getContext('2d', { willReadFrequently: true });
    draw(ctx, height);
    const pixels = ctx.getImageData(0, 0, W, height);
    const grey = toGrey(pixels.data, W, height);
    const out = view.getContext('2d');
    if (options.colour) {
      const shown = out.createImageData(W, height);
      for (let i = 0; i < grey.data.length; i++) {
        const t = grey.data[i] / 255;
        shown.data.set([255 * Math.min(1, t * 2), 255 * Math.max(0, t * 2 - 1), 255 * Math.max(0, 1 - t * 2), 255], i * 4);
      }
      out.putImageData(shown, 0, 0);
    } else out.putImageData(pixels, 0, 0);

    const base = options.mode === 'schlieren' ? reference : previous;
    if (base) {
      let vectors = blockFlow(base, grey);
      if (options.shake) vectors = removeShake(vectors);
      let moving = 0, textured = 0;
      for (const v of vectors) {
        if (!v.valid) continue;
        textured++;
        const size = Math.hypot(v.dx, v.dy);
        if (size < options.threshold) continue;
        moving++;
        const strength = size / (options.mode === 'schlieren' ? 1.5 : 6);
        out.globalAlpha = 0.35; out.fillStyle = heat(strength); out.fillRect(v.x - 8, v.y - 8, 16, 16);
        out.globalAlpha = 1; out.strokeStyle = '#fff'; out.lineWidth = 1;
        out.beginPath(); out.moveTo(v.x, v.y); out.lineTo(v.x + v.dx * options.gain, v.y + v.dy * options.gain); out.stroke();
        out.fillStyle = '#fff'; out.fillRect(v.x + v.dx * options.gain - 1, v.y + v.dy * options.gain - 1, 2, 2);
      }
      status.textContent = textured < vectors.length * 0.1
        ? 'Too little detail to measure motion. Add a textured background or more smoke.'
        : `${moving} of ${textured} measurable blocks show movement above ${options.threshold} px.`;
    } else if (options.mode === 'schlieren') status.textContent = 'Keep camera and background still, with no disturbance, then press “Set reference”.';
    previous = grey;
  }

  function loop() {
    const mine = ++run;
    clearTimeout(timer);
    const tick = () => {
      if (mine !== run || !draw || !view.isConnected) return;
      const ratio = video.videoWidth ? video.videoHeight / video.videoWidth : 0.75;
      if (video.hidden || (!video.paused && video.readyState >= 2)) process(Math.round(W * ratio));
      timer = setTimeout(tick, 80);
    };
    tick();
  }

  async function openCamera(deviceId) {
    stop();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId: { exact: deviceId } } : true });
      video.srcObject = stream; video.hidden = false;
      await video.play();
      draw = (ctx, height) => ctx.drawImage(video, 0, 0, W, height);
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      devices.replaceChildren(...cameras.map((d, i) => h('option', { value: d.deviceId }, d.label || `Camera ${i + 1}`)));
      devices.value = stream.getVideoTracks()[0].getSettings().deviceId;
      devices.hidden = cameras.length < 2;
      loop();
    } catch { stop(); status.textContent = 'Camera unavailable or permission refused. You can upload a video instead.'; }
  }

  function testPattern() {
    stop();
    let frame = 0;
    const background = Array.from({ length: 900 }, (_, i) => [(i * 73) % W, (i * 151) % 240, 3 + (i % 4), (i * 47) % 255]);
    draw = (ctx) => {
      frame++;
      ctx.fillStyle = '#777'; ctx.fillRect(0, 0, W, 240);
      for (const [x, y, size, g] of background) {
        const inside = Math.hypot(x - 160, y - 120) < 55;
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(x + (inside ? 2 * Math.sin(frame / 2) : 0), y, size, size);
      }
    };
    loop();
  }

  const check = (label, key) => h('label', { class: 'inline' }, h('input', { type: 'checkbox', onchange: (e) => { options[key] = e.target.checked; } }), ` ${label}`);
  const range = (label, key, min, max, step) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { type: 'range', min, max, step, value: options[key], oninput: (e) => { options[key] = +e.target.value; } }));

  return [
    card('What this can and cannot see',
      h('p', {}, 'No camera sees clean air. A thermal camera measures surface temperatures, and moving air at one temperature is invisible to it. This tool measures movement of picture detail, so it shows air only where something makes it visible:'),
      h('ul', {},
        h('li', {}, h('b', {}, 'Smoke, mist or wool tufts'), ' in any camera, thermal or ordinary.'),
        h('li', {}, h('b', {}, 'Thermal camera footage'), ' of warm or cold patterns that move.'),
        h('li', {}, h('b', {}, 'Background schlieren'), ': a still, finely patterned background viewed through air of a different temperature (a heat gun or candle shows it; a cyclist’s wake at air temperature will usually not).')),
      h('p', { class: 'muted' }, 'Results are image motion in pixels, not air speed, temperature or drag, and they do not change CdA. ', badge('Estimated'))),
    card('Live view',
      h('div', { class: 'row' },
        h('button', { onclick: () => openCamera() }, 'Use camera'),
        h('label', { class: 'button' }, 'Upload video', h('input', { type: 'file', accept: 'video/*', hidden: true, onchange: (e) => {
          const file = e.target.files[0];
          if (!file) return;
          stop();
          video.src = URL.createObjectURL(file); video.hidden = false;
          draw = (ctx, height) => ctx.drawImage(video, 0, 0, W, height);
          video.play().catch(() => {});
          video.onerror = () => { status.textContent = 'This video format cannot be read by the browser.'; };
          loop();
        } })),
        h('button', { class: 'secondary', onclick: testPattern }, 'Test pattern'),
        h('button', { class: 'secondary', onclick: () => { stop(); status.textContent = 'Stopped.'; } }, 'Stop'),
        devices),
      h('p', { class: 'muted' }, 'A USB thermal camera works only if your computer lists it as an ordinary webcam. Otherwise record with its own app and upload the video.'),
      h('div', { class: 'fields' },
        h('label', { class: 'field' }, h('span', {}, 'Method'), h('select', { onchange: (e) => { options.mode = e.target.value; reference = null; } },
          h('option', { value: 'motion' }, 'Motion between frames'), h('option', { value: 'schlieren' }, 'Background schlieren (against a reference)'))),
        range('Ignore movement below (pixels)', 'threshold', 0.05, 2, 0.05),
        range('Arrow length', 'gain', 1, 20, 1)),
      h('div', { class: 'row' },
        check('Remove camera shake', 'shake'), check('False colour by brightness (not temperature)', 'colour'),
        h('button', { class: 'secondary', onclick: () => { reference = previous; } }, 'Set reference'),
        h('button', { class: 'secondary', onclick: () => view.toBlob((b) => download('airflow-snapshot.png', b)) }, 'Save snapshot')),
      view, status, video),
  ];
}
