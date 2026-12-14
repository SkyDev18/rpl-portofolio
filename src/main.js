import * as THREE from 'three';
import './styles.css';
import { loadConfig } from './core/config.js';
import { useRadialFog } from './core/fog.js';
import { screenLateral } from './core/framing.js';
import { START_LEAD, computeRing } from './core/loop.js';
import { planVisibility } from './core/visibility.js';
import { STACKED_QUERY, REDUCED_MOTION_QUERY, hasCoarsePointer, isStacked, prefersReducedMotion, watchQuery } from './core/viewport.js';
import { CameraRig } from './gallery/CameraRig.js';
import { Corridor } from './gallery/Corridor.js';
import { DetailPanel } from './gallery/DetailPanel.js';
import { GalleryController } from './gallery/GalleryController.js';
import { InputController } from './interactions/InputController.js';

const $ = (id) => document.getElementById(id);

// Look constants carried over unchanged from the original scaffold.
const MAX_PIXEL_RATIO = 1.6;
const fovFor = (width) => (width < 700 ? 74 : 66);

function showError(error) {
  console.error(error);
  $('loading').hidden = true;
  const box = $('error-message');
  box.hidden = false;
  box.textContent = `Could not start gallery: ${error.message}`;
}

async function init() {
  const config = await loadConfig();
  const { website, gallery, appearance, projects } = config;

  // ---- static text from YAML ---------------------------------------------
  const brand = $('brand-mark');
  brand.textContent = website.logoText;
  if (website.logoImageUrl) {
    const logo = new Image();
    logo.alt = website.name;
    logo.onload = () => brand.replaceChildren(logo); // swap the text for the image only once it has loaded
    logo.onerror = () => console.warn(`[gallery] Could not load logo_image: ${website.logoImageUrl}`);
    logo.src = website.logoImageUrl;
  }
  $('welcome-title').textContent = website.welcomeTitle;
  $('welcome-subtitle').textContent = website.welcomeSubtitle;
  $('start-button').textContent = website.startLabel;
  document.title = `${website.name} — 3D Portfolio`;
  $('navigation-hint').textContent = hasCoarsePointer()
    ? 'Swipe to move · Tap a screen to explore'
    : 'Scroll to move · Select a screen to explore';

  // ---- renderer / scene / camera -----------------------------------------
  useRadialFog(); // must run before any material compiles (see core/fog.js)
  const canvas = $('world');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault()); // allow three.js to restore it

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(appearance.background);
  // Spacing / fog / screen visibility are planned together so the same project is never visible twice at once.
  const plan = planVisibility({ projectCount: projects.length, spacing: gallery.screenSpacing, looping: gallery.looping });
  scene.fog = new THREE.Fog(scene.background, plan.fogNear, plan.fogFar);
  scene.add(new THREE.HemisphereLight('#fff', '#c5d1d5', 2));
  const sun = new THREE.DirectionalLight('#fff', 1.5);
  sun.position.set(-4, 10, 4);
  scene.add(sun);

  // Anything farther than the fog is invisible anyway, so the far plane sits just past it.
  const camera = new THREE.PerspectiveCamera(fovFor(innerWidth), innerWidth / innerHeight, 0.25, plan.fogFar + 5); // nearest geometry is >5 units away: a larger near plane gives much better depth precision

  // ---- corridor -----------------------------------------------------------
  const ring = computeRing({
    spacing: plan.spacing,
    fogFar: plan.fogFar,
    halfWidth: gallery.corridorWidth / 2,
  });
  const lowPower = hasCoarsePointer();
  const corridor = new Corridor({
    projects,
    ring,
    width: gallery.corridorWidth,
    height: gallery.corridorHeight,
    looping: gallery.looping,
    colors: { floor: appearance.floorColor, wall: appearance.wallColor },
    anisotropy: Math.min(lowPower ? 2 : 4, renderer.capabilities.getMaxAnisotropy()),
    screenRange: plan.screenRange,
    fadeStart: plan.fadeStart,
  });
  scene.add(corridor.group);

  // ---- rig, panel, controller --------------------------------------------
  const rig = new CameraRig(camera, {
    spacing: plan.spacing,
    projectCount: projects.length,
    looping: gallery.looping,
    startTravel: -START_LEAD,
  });
  rig.setViewport(innerWidth, innerHeight);

  const panel = new DetailPanel(document);
  const raycaster = new THREE.Raycaster();
  raycaster.far = plan.fogFar * 0.85; // do not let people click screens they cannot see
  const ndc = new THREE.Vector2();

  const app = $('app');
  const toggle = $('auto-toggle');
  const controller = new GalleryController({
    rig,
    panel,
    spacing: plan.spacing,
    lateral: screenLateral(gallery.corridorWidth),
    autoSpeed: gallery.movementSpeed,
    autoDefault: gallery.autoMovement,
    reducedMotion: prefersReducedMotion,
    getViewport: () => ({ aspect: innerWidth / innerHeight, vfov: camera.fov, stacked: window.matchMedia(STACKED_QUERY).matches }),
    pick: (x, y) => {
      ndc.set(x, y);
      raycaster.setFromCamera(ndc, camera);
      return corridor.pick(raycaster);
    },
    onChange: ({ phase, auto, mode }) => {
      app.dataset.phase = phase === 'welcome' ? 'welcome' : 'explore';
      app.dataset.state = phase;
      app.dataset.mode = mode;
      toggle.textContent = `Auto: ${auto ? 'On' : 'Off'}`;
      toggle.setAttribute('aria-pressed', String(auto));
      $('mode-label').textContent = mode === 'paused' ? 'PAUSED' : mode === 'manual' ? 'MANUAL' : 'AUTO';
    },
  });
  controller.sync();

  // ---- input --------------------------------------------------------------
  const input = new InputController({
    element: canvas,
    wheelSpeed: gallery.manualSpeed,
    scrollDownForward: gallery.scrollDownForward,
    onScroll: (units) => controller.scroll(units),
    onEscape: () => controller.escape(),
    onTap: ({ clientX, clientY }) => {
      const r = canvas.getBoundingClientRect();
      controller.tap(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    },
  });
  $('start-button').addEventListener('click', () => controller.start());
  toggle.addEventListener('click', () => controller.setAuto(!controller.auto));

  // ---- resize / media-query changes --------------------------------------
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.fov = fovFor(innerWidth);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(innerWidth, innerHeight);
    rig.setViewport(innerWidth, innerHeight); // re-applies the off-axis shift (also updates the projection)
    camera.updateProjectionMatrix();
    controller.refreshFraming();
  };
  window.addEventListener('resize', resize);
  const stopStacked = watchQuery(STACKED_QUERY, resize);
  const stopReduced = watchQuery(REDUCED_MOTION_QUERY, (reduced) => reduced && controller.phase === 'browse' && controller.setAuto(false));

  // ---- loop ---------------------------------------------------------------
  let last = performance.now();
  let frames = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05); // clamp: tab switches must not cause a lurch
    last = now;
    controller.update(dt);
    corridor.update(rig.travel);
    renderer.render(scene, camera);
    frames++;
  };
  requestAnimationFrame(frame);

  $('loading').hidden = true;

  // Opt-in test/debug handle: add ?debug to the URL (always on under `vite dev`).
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
    window.__myWorld = { THREE, Corridor, computeRing, camera, rig, corridor, controller, ring, plan, config, scene, renderer, get frames() { return frames; }, stop: () => { stopStacked(); stopReduced(); input.dispose(); } };
  }
}

init().catch(showError);
