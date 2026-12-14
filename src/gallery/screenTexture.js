import * as THREE from 'three';

/** Rectangle that makes an iw x ih image COVER a w x h canvas (centred, cropped, aspect ratio kept). */
export function coverRect(iw, ih, w, h) {
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s;
  const dh = ih * s;
  return { dx: (w - dw) / 2, dy: (h - dh) / 2, dw, dh };
}

// Generated placeholder artwork (same look as the original scaffold). One texture is
// created per *project*, never per screen slot, so recycling never allocates.
// If the project has an `image` (YAML), it is loaded and drawn over the placeholder into the SAME canvas; the placeholder
// stays visible while loading and when the image cannot be loaded (a warning is logged).
export function createPlaceholderTexture(project, index) {
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = 640;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 900, 640);
  grad.addColorStop(0, '#edf3f4');
  grad.addColorStop(1, '#b9d4d8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 900, 640);
  ctx.fillStyle = '#263b44';
  ctx.font = '600 42px Arial';
  ctx.fillText(project.category || 'PROJECT', 55, 85);
  ctx.font = '700 62px Arial';
  ctx.fillText(project.title || 'Untitled', 55, 260, 790);
  ctx.font = '28px Arial';
  ctx.fillStyle = '#62777e';
  ctx.fillText(String(index + 1).padStart(2, '0'), 55, 575);
  const texture = new THREE.CanvasTexture(c);
  if (project.imageUrl) {
    texture.colorSpace = THREE.SRGBColorSpace; // photos are sRGB; the plain placeholder keeps its original look
    const img = new Image();
    img.crossOrigin = 'anonymous'; // remote images need CORS headers or the browser refuses to upload them to WebGL
    img.onload = () => {
      const r = coverRect(img.naturalWidth, img.naturalHeight, c.width, c.height);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height); // transparent PNGs must not show the placeholder text through
      ctx.drawImage(img, r.dx, r.dy, r.dw, r.dh);
      texture.needsUpdate = true;
      texture.userData.imageLoaded = true;
    };
    img.onerror = () => console.warn(`[gallery] Could not load image for "${project.title}": ${project.imageUrl}. Check the path in projects.yml (files go in public/).`);
    img.src = project.imageUrl;
  }
  return texture;
}
