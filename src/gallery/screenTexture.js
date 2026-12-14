
import * as THREE from 'three';

/** Rectangle that makes an iw x ih image COVER a w x h canvas. */
export function coverRect(iw, ih, w, h) {
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s;
  const dh = ih * s;

  return {
    dx: (w - dw) / 2,
    dy: (h - dh) / 2,
    dw,
    dh,
  };
}

/** Resolve image paths for localhost and GitHub Pages. */
function resolveImageUrl(path) {
  if (!path) return '';

  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const cleanPath = path
    .replace(/^\/+/, '')
    .replace(/^public\//, '');

  return `${import.meta.env.BASE_URL}${cleanPath}`;
}

// Create one texture per project.
export function createPlaceholderTexture(project, index) {
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = 640;

  const ctx = c.getContext('2d');

  // Placeholder background
  const grad = ctx.createLinearGradient(0, 0, 900, 640);
  grad.addColorStop(0, '#edf3f4');
  grad.addColorStop(1, '#b9d4d8');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 900, 640);

  // Category
  ctx.fillStyle = '#263b44';
  ctx.font = '600 42px Arial';
  ctx.fillText(project.category || 'PROJECT', 55, 85);

  // Project title
  ctx.font = '700 62px Arial';
  ctx.fillText(project.title || 'Untitled', 55, 260, 790);

  // Project number
  ctx.font = '28px Arial';
  ctx.fillStyle = '#62777e';
  ctx.fillText(String(index + 1).padStart(2, '0'), 55, 575);

  const texture = new THREE.CanvasTexture(c);

  if (project.imageUrl) {
    texture.colorSpace = THREE.SRGBColorSpace;

    const img = new Image();

    img.crossOrigin = 'anonymous';

    img.onload = () => {
      const r = coverRect(
        img.naturalWidth,
        img.naturalHeight,
        c.width,
        c.height
      );

      // Clear placeholder before drawing the real image
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);

      ctx.drawImage(img, r.dx, r.dy, r.dw, r.dh);

      texture.needsUpdate = true;
      texture.userData.imageLoaded = true;
    };

    img.onerror = () => {
      console.warn(
        `[gallery] Could not load image for "${project.title}": ${project.imageUrl}`
      );
    };

    img.src = resolveImageUrl(project.imageUrl);
  }

  return texture;
}
