// Interactive touch & mouse HTML5 Canvas Photo Editor (crop, rotate, flip, color adjustments)

const ASPECT_RATIOS = {
  free: null,
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '3:2': 3 / 2,
  '1:1': 1,
  '9:16': 9 / 16,
};

const PRESETS = {
  original: { brightness: 100, contrast: 100, saturation: 100, warmth: 0 },
  bright: { brightness: 114, contrast: 105, saturation: 108, warmth: 6 },
  warm: { brightness: 104, contrast: 106, saturation: 112, warmth: 24 },
  vivid: { brightness: 104, contrast: 116, saturation: 132, warmth: 8 },
  bw: { brightness: 104, contrast: 118, saturation: 0, warmth: 0 },
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function applyPixelAdjustments(ctx, width, height, { brightness, contrast, saturation, warmth }) {
  if (brightness === 100 && contrast === 100 && saturation === 100 && warmth === 0) {
    return;
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  const bFactor = brightness / 100;
  const cFactor = contrast / 100;
  const sFactor = saturation / 100;
  const warmShift = warmth * 0.9; // warm adds subtle red/yellow, cool adds subtle blue

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // Brightness
    r *= bFactor;
    g *= bFactor;
    b *= bFactor;

    // Contrast around midpoint 128
    r = (r - 128) * cFactor + 128;
    g = (g - 128) * cFactor + 128;
    b = (b - 128) * cFactor + 128;

    // Warmth / temperature
    if (warmShift !== 0) {
      r += warmShift;
      g += warmShift * 0.25;
      b -= warmShift * 0.85;
    }

    // Saturation (Rec. 709 luma)
    if (sFactor !== 1) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luma + (r - luma) * sFactor;
      g = luma + (g - luma) * sFactor;
      b = luma + (b - luma) * sFactor;
    }

    data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  ctx.putImageData(imageData, 0, 0);
}

export function createPhotoEditor({ onSave }) {
  const els = {
    modal: document.getElementById('editor-modal'),
    closeBtn: document.getElementById('editor-close-btn'),
    resetBtn: document.getElementById('editor-reset-btn'),
    saveBtn: document.getElementById('editor-save-btn'),
    stage: document.getElementById('editor-stage'),
    loading: document.getElementById('editor-loading'),
    canvasWrap: document.getElementById('editor-canvas-wrap'),
    canvas: document.getElementById('editor-canvas'),
    cropBox: document.getElementById('editor-crop-box'),
    replaceCheck: document.getElementById('editor-replace-check'),
    rotateLeftBtn: document.getElementById('editor-rotate-left'),
    rotateRightBtn: document.getElementById('editor-rotate-right'),
    flipHBtn: document.getElementById('editor-flip-h'),
    aspectBtns: Array.from(document.querySelectorAll('.aspect-btn')),
    presetBtns: Array.from(document.querySelectorAll('.preset-btn')),
    modeTabs: Array.from(document.querySelectorAll('.editor-mode-btn')),
    cropControls: document.getElementById('editor-crop-controls'),
    adjustControls: document.getElementById('editor-adjust-controls'),
    sliderBrightness: document.getElementById('slider-brightness'),
    sliderContrast: document.getElementById('slider-contrast'),
    sliderSaturation: document.getElementById('slider-saturation'),
    sliderWarmth: document.getElementById('slider-warmth'),
    valBrightness: document.getElementById('val-brightness'),
    valContrast: document.getElementById('val-contrast'),
    valSaturation: document.getElementById('val-saturation'),
    valWarmth: document.getElementById('val-warmth'),
  };

  const ctx = els.canvas.getContext('2d', { willReadFrequently: true });

  const ed = {
    open: false,
    asset: null,
    albumId: null,
    img: null,
    mode: 'crop', // 'crop' | 'adjust'
    rotation: 0,
    flipH: false,
    aspect: 'free',
    crop: { x: 0, y: 0, w: 1, h: 1 }, // normalized 0..1 on transformed image
    brightness: 100,
    contrast: 100,
    saturation: 100,
    warmth: 0,
    preset: 'original',
    saving: false,
    drag: null,
  };

  function getTransformedSize() {
    if (!ed.img) return { w: 1, h: 1 };
    const rotated = ed.rotation === 90 || ed.rotation === 270;
    return {
      w: rotated ? ed.img.naturalHeight : ed.img.naturalWidth,
      h: rotated ? ed.img.naturalWidth : ed.img.naturalHeight,
    };
  }

  function resetState() {
    ed.rotation = 0;
    ed.flipH = false;
    ed.aspect = 'free';
    ed.crop = { x: 0, y: 0, w: 1, h: 1 };
    ed.brightness = 100;
    ed.contrast = 100;
    ed.saturation = 100;
    ed.warmth = 0;
    ed.preset = 'original';
    syncControls();
    renderCanvas();
  }

  function setMode(mode) {
    ed.mode = mode;
    for (const btn of els.modeTabs) {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    }
    els.cropControls.classList.toggle('hidden', mode !== 'crop');
    els.adjustControls.classList.toggle('hidden', mode !== 'adjust');
    els.cropBox.classList.toggle('dimmed', mode !== 'crop');
  }

  function syncControls() {
    els.sliderBrightness.value = String(ed.brightness);
    els.sliderContrast.value = String(ed.contrast);
    els.sliderSaturation.value = String(ed.saturation);
    els.sliderWarmth.value = String(ed.warmth);

    els.valBrightness.textContent = `${ed.brightness}%`;
    els.valContrast.textContent = `${ed.contrast}%`;
    els.valSaturation.textContent = `${ed.saturation}%`;
    els.valWarmth.textContent = ed.warmth > 0 ? `+${ed.warmth}` : String(ed.warmth);

    for (const btn of els.aspectBtns) {
      btn.classList.toggle('active', btn.dataset.aspect === ed.aspect);
    }
    for (const btn of els.presetBtns) {
      btn.classList.toggle('active', btn.dataset.preset === ed.preset);
    }
  }

  function fitCropToAspect(aspectKey) {
    ed.aspect = aspectKey;
    const ratio = ASPECT_RATIOS[aspectKey];
    if (!ratio) {
      syncControls();
      renderCropBox();
      return;
    }

    const { w: imgW, h: imgH } = getTransformedSize();
    const imgRatio = imgW / imgH;

    let cropW;
    let cropH;
    if (imgRatio > ratio) {
      cropH = 1;
      cropW = ratio / imgRatio;
    } else {
      cropW = 1;
      cropH = imgRatio / ratio;
    }

    ed.crop = {
      x: (1 - cropW) / 2,
      y: (1 - cropH) / 2,
      w: cropW,
      h: cropH,
    };

    syncControls();
    renderCropBox();
  }

  function renderCanvas() {
    if (!ed.img) return;
    const { w: srcW, h: srcH } = getTransformedSize();

    // Fit preview canvas nicely inside the stage (max 960px for crisp, responsive rendering)
    const maxW = Math.min(els.stage.clientWidth - 24 || 640, 820);
    const maxH = Math.min(Math.max(window.innerHeight * 0.44, 240), 460);
    const scale = Math.min(maxW / srcW, maxH / srcH, 1);

    const displayW = Math.max(120, Math.round(srcW * scale));
    const displayH = Math.max(120, Math.round(srcH * scale));

    els.canvas.width = displayW;
    els.canvas.height = displayH;
    els.canvasWrap.style.width = `${displayW}px`;
    els.canvasWrap.style.height = `${displayH}px`;

    ctx.save();
    ctx.clearRect(0, 0, displayW, displayH);
    ctx.translate(displayW / 2, displayH / 2);
    ctx.rotate((ed.rotation * Math.PI) / 180);
    if (ed.flipH) ctx.scale(-1, 1);

    const drawW = ed.rotation === 90 || ed.rotation === 270 ? displayH : displayW;
    const drawH = ed.rotation === 90 || ed.rotation === 270 ? displayW : displayH;
    ctx.drawImage(ed.img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    applyPixelAdjustments(ctx, displayW, displayH, ed);
    renderCropBox();
  }

  function renderCropBox() {
    const { x, y, w, h } = ed.crop;
    els.cropBox.style.left = `${x * 100}%`;
    els.cropBox.style.top = `${y * 100}%`;
    els.cropBox.style.width = `${w * 100}%`;
    els.cropBox.style.height = `${h * 100}%`;
  }

  function onPointerDown(e) {
    if (!ed.img || ed.saving) return;
    const handle = e.target.closest('[data-handle]')?.dataset.handle;
    const action = handle || (e.target.closest('#editor-crop-box') ? 'move' : null);
    if (!action) return;

    e.preventDefault();
    const rect = els.canvasWrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    ed.drag = {
      action,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      rectW: rect.width,
      rectH: rect.height,
      orig: { ...ed.crop },
    };

    els.cropBox.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e) {
    if (!ed.drag || e.pointerId !== ed.drag.pointerId) return;
    e.preventDefault();

    const { action, startX, startY, rectW, rectH, orig } = ed.drag;
    const dx = (e.clientX - startX) / rectW;
    const dy = (e.clientY - startY) / rectH;
    const minSize = 0.12;

    if (action === 'move') {
      ed.crop = {
        x: clamp(orig.x + dx, 0, 1 - orig.w),
        y: clamp(orig.y + dy, 0, 1 - orig.h),
        w: orig.w,
        h: orig.h,
      };
      renderCropBox();
      return;
    }

    const lockedRatio = ASPECT_RATIOS[ed.aspect];
    const { w: imgW, h: imgH } = getTransformedSize();
    const normRatio = lockedRatio ? lockedRatio / (imgW / imgH) : null;

    let left = orig.x;
    let right = orig.x + orig.w;
    let top = orig.y;
    let bottom = orig.y + orig.h;

    if (action.includes('w')) left = clamp(orig.x + dx, 0, right - minSize);
    if (action.includes('e')) right = clamp(orig.x + orig.w + dx, left + minSize, 1);
    if (action.includes('n')) top = clamp(orig.y + dy, 0, bottom - minSize);
    if (action.includes('s')) bottom = clamp(orig.y + orig.h + dy, top + minSize, 1);

    let newW = right - left;
    let newH = bottom - top;

    if (normRatio) {
      // Lock aspect ratio relative to the dragged corner's opposite anchor
      newH = newW / normRatio;
      if (action.includes('n')) {
        top = bottom - newH;
        if (top < 0) {
          top = 0;
          newH = bottom;
          newW = newH * normRatio;
          if (action.includes('w')) left = right - newW;
          else right = left + newW;
        }
      } else {
        bottom = top + newH;
        if (bottom > 1) {
          bottom = 1;
          newH = 1 - top;
          newW = newH * normRatio;
          if (action.includes('w')) left = right - newW;
          else right = left + newW;
        }
      }
      if (left < 0) {
        left = 0;
        newW = right;
        newH = newW / normRatio;
        if (action.includes('n')) top = bottom - newH;
      }
      if (right > 1) {
        right = 1;
        newW = 1 - left;
        newH = newW / normRatio;
        if (action.includes('n')) top = bottom - newH;
      }
      if (newW < minSize || newH < minSize) return;
    }

    ed.crop = {
      x: clamp(left, 0, 1 - minSize),
      y: clamp(top, 0, 1 - minSize),
      w: clamp(newW, minSize, 1 - clamp(left, 0, 1 - minSize)),
      h: clamp(newH, minSize, 1 - clamp(top, 0, 1 - minSize)),
    };
    renderCropBox();
  }

  function onPointerUp(e) {
    if (!ed.drag || e.pointerId !== ed.drag.pointerId) return;
    ed.drag = null;
  }

  async function exportEditedBlob() {
    const { w: srcW, h: srcH } = getTransformedSize();

    // Render full transformed image to an intermediate canvas (cap at 2560px to stay super fast on mobile)
    const maxDim = 2560;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const fullW = Math.max(1, Math.round(srcW * scale));
    const fullH = Math.max(1, Math.round(srcH * scale));

    const temp = document.createElement('canvas');
    temp.width = fullW;
    temp.height = fullH;
    const tCtx = temp.getContext('2d', { willReadFrequently: true });

    tCtx.translate(fullW / 2, fullH / 2);
    tCtx.rotate((ed.rotation * Math.PI) / 180);
    if (ed.flipH) tCtx.scale(-1, 1);

    const drawW = ed.rotation === 90 || ed.rotation === 270 ? fullH : fullW;
    const drawH = ed.rotation === 90 || ed.rotation === 270 ? fullW : fullH;
    tCtx.drawImage(ed.img, -drawW / 2, -drawH / 2, drawW, drawH);

    // Extract cropped region
    const sx = Math.round(ed.crop.x * fullW);
    const sy = Math.round(ed.crop.y * fullH);
    const sw = Math.max(1, Math.round(ed.crop.w * fullW));
    const sh = Math.max(1, Math.round(ed.crop.h * fullH));

    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    const oCtx = out.getContext('2d', { willReadFrequently: true });
    oCtx.drawImage(temp, sx, sy, sw, sh, 0, 0, sw, sh);

    applyPixelAdjustments(oCtx, sw, sh, ed);

    return new Promise((resolve, reject) => {
      out.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Impossible de générer l’image modifiée.'));
        },
        'image/jpeg',
        0.92
      );
    });
  }

  function open({ asset, albumId }) {
    ed.open = true;
    ed.asset = asset;
    ed.albumId = albumId;
    ed.img = null;
    ed.saving = false;
    els.replaceCheck.checked = true;
    els.saveBtn.disabled = true;
    els.saveBtn.textContent = 'Enregistrer';
    els.loading.classList.remove('hidden');
    els.canvasWrap.classList.add('hidden');
    els.modal.classList.remove('hidden');
    setMode('crop');

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!ed.open) return;
      ed.img = img;
      els.loading.classList.add('hidden');
      els.canvasWrap.classList.remove('hidden');
      els.saveBtn.disabled = false;
      resetState();
    };
    img.onerror = () => {
      if (!ed.open) return;
      els.loading.textContent = 'Impossible de charger cette photo pour la modifier.';
    };
    img.src = `/api/thumbnail/${encodeURIComponent(asset.id)}?size=preview`;
  }

  function close() {
    ed.open = false;
    ed.img = null;
    ed.drag = null;
    els.modal.classList.add('hidden');
  }

  /* Bind Events */
  els.closeBtn.addEventListener('click', close);
  els.resetBtn.addEventListener('click', resetState);

  for (const btn of els.modeTabs) {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  }

  els.rotateLeftBtn.addEventListener('click', () => {
    ed.rotation = (ed.rotation + 270) % 360;
    ed.crop = { x: 0, y: 0, w: 1, h: 1 };
    if (ed.aspect !== 'free') fitCropToAspect(ed.aspect);
    renderCanvas();
  });

  els.rotateRightBtn.addEventListener('click', () => {
    ed.rotation = (ed.rotation + 90) % 360;
    ed.crop = { x: 0, y: 0, w: 1, h: 1 };
    if (ed.aspect !== 'free') fitCropToAspect(ed.aspect);
    renderCanvas();
  });

  els.flipHBtn.addEventListener('click', () => {
    ed.flipH = !ed.flipH;
    renderCanvas();
  });

  for (const btn of els.aspectBtns) {
    btn.addEventListener('click', () => fitCropToAspect(btn.dataset.aspect));
  }

  for (const btn of els.presetBtns) {
    btn.addEventListener('click', () => {
      const key = btn.dataset.preset;
      const preset = PRESETS[key];
      if (!preset) return;
      ed.preset = key;
      ed.brightness = preset.brightness;
      ed.contrast = preset.contrast;
      ed.saturation = preset.saturation;
      ed.warmth = preset.warmth;
      syncControls();
      renderCanvas();
    });
  }

  function bindSlider(input, prop) {
    input.addEventListener('input', () => {
      ed[prop] = Number(input.value);
      ed.preset = '';
      syncControls();
      renderCanvas();
    });
  }
  bindSlider(els.sliderBrightness, 'brightness');
  bindSlider(els.sliderContrast, 'contrast');
  bindSlider(els.sliderSaturation, 'saturation');
  bindSlider(els.sliderWarmth, 'warmth');

  els.cropBox.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('resize', () => {
    if (ed.open && ed.img) renderCanvas();
  });

  els.saveBtn.addEventListener('click', async () => {
    if (!ed.img || ed.saving) return;
    ed.saving = true;
    els.saveBtn.disabled = true;
    els.saveBtn.textContent = 'Enregistrement...';

    try {
      const blob = await exportEditedBlob();
      const baseName = (ed.asset.originalFileName || 'photo').replace(/\.[^.]+$/, '');
      const filename = `${baseName}-modifie.jpg`;
      await onSave({
        blob,
        filename,
        albumId: ed.albumId,
        originalAsset: ed.asset,
        replaceInAlbum: els.replaceCheck.checked,
      });
      close();
    } catch (err) {
      alert(err.message || 'Erreur lors de l’enregistrement.');
    } finally {
      ed.saving = false;
      els.saveBtn.disabled = false;
      els.saveBtn.textContent = 'Enregistrer';
    }
  });

  return { open, close };
}
