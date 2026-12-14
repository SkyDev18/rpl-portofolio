import yaml from 'js-yaml';

// The YAML file stays the single source of truth for content. This module only
// *reads* it defensively: bad or missing values fall back to the same defaults
// the original scaffold used, and numeric values are clamped so a typo in the
// YAML can never produce NaN geometry or an infinite loop.

const num = (value, fallback, min, max) => {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};
// Strict boolean: true/false (or the strings "true"/"false"). Anything else warns and uses the fallback.
const bool = (value, fallback, name) => {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string' && ['true', 'false'].includes(value.trim().toLowerCase())) return value.trim().toLowerCase() === 'true';
  console.warn(`[config] ${name} must be true or false (got ${JSON.stringify(value)}); using ${fallback}.`);
  return fallback;
};
const str = (value, fallback) => (typeof value === 'string' && value.trim() ? value : fallback);

/**
 * Turn a YAML asset path into a URL. "/assets/a.png" and "assets/a.png" both mean public/assets/a.png (served from the
 * site root, respecting Vite's BASE_URL); http(s):, data: and blob: URLs are used as they are. Empty => ''.
 */
export function resolveAssetUrl(path, base = import.meta.env?.BASE_URL ?? '/') {
  if (typeof path !== 'string' || !path.trim()) return '';
  const p = path.trim();
  if (/^(https?:|data:|blob:)/i.test(p)) return p;
  return `${base.endsWith('/') ? base : `${base}/`}${p.replace(/^\.?\/+/, '')}`;
}

export function normalizeConfig(raw) {
  const website = raw?.website ?? {};
  const gallery = raw?.gallery ?? {};
  const appearance = raw?.appearance ?? {};

  const rawProjects = Array.isArray(raw?.projects) ? raw.projects : [];
  const projects = [];
  rawProjects.forEach((p, i) => {
    if (!p || typeof p !== 'object') {
      console.warn(`[config] projects[${i}] is not an object and was skipped.`);
      return;
    }
    projects.push({
      id: str(p.id, `project-${i + 1}`),
      title: str(p.title, 'Untitled'),
      category: str(p.category, 'PROJECT'),
      image: str(p.image, ''),
      imageUrl: resolveAssetUrl(p.image),
      description: str(p.description, ''),
      technologies: Array.isArray(p.technologies) ? p.technologies.map(String).filter(Boolean) : [],
      status: str(p.status, ''),
    });
  });
  if (!projects.length) throw new Error('Add at least one project under projects in projects.yml');

  return {
    website: {
      name: str(website.name, 'My World'),
      logoText: str(website.logo_text, 'R'),
      logoImageUrl: resolveAssetUrl(website.logo_image), // optional: shown instead of the text when it loads
      welcomeTitle: str(website.welcome_title, 'Welcome to My World.'),
      welcomeSubtitle: str(website.welcome_subtitle, 'Explore my projects and creativity.'),
      startLabel: str(website.start_label, 'Start Exploring'),
    },
    gallery: {
      autoMovement: gallery.auto_movement !== false,
      movementSpeed: num(gallery.movement_speed, 1.15, 0, 10),
      manualSpeed: num(gallery.manual_speed, 0.012, 0.001, 0.1),
      looping: gallery.looping !== false,
      // true (default): wheel down = forward, wheel up = backward. false: reversed.
      scrollDownForward: bool(gallery.scroll_direction, true, 'gallery.scroll_direction'),
      // 8 is the smallest spacing at which a 5-unit-long screen frame still has breathing room.
      screenSpacing: num(gallery.screen_spacing, 12, 8, 60),
      corridorWidth: num(gallery.corridor_width, 12, 8, 30),
      corridorHeight: num(gallery.corridor_height, 7, 4, 20),
    },
    appearance: {
      background: str(appearance.background, '#e9eef0'),
      wallColor: str(appearance.wall_color, '#e7ecee'),
      floorColor: str(appearance.floor_color, '#dce3e6'),
    },
    projects,
  };
}

export async function loadConfig(url = `${import.meta.env?.BASE_URL ?? '/'}config/projects.yml`) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}`);
  return normalizeConfig(yaml.load(await response.text()));
}
