import { describe, expect, it, vi } from 'vitest';
import { normalizeConfig, resolveAssetUrl } from '../src/core/config.js';

describe('normalizeConfig', () => {
  it('reads the shipped YAML shape and keeps project count dynamic', () => {
    const cfg = normalizeConfig({ projects: Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, title: `T${i}` })) });
    expect(cfg.projects).toHaveLength(11);
  });

  it('throws a helpful message with no projects', () => {
    expect(() => normalizeConfig({ projects: [] })).toThrow(/at least one project/i);
    expect(() => normalizeConfig({})).toThrow(/at least one project/i);
  });

  it('falls back to the original defaults and clamps hostile numbers', () => {
    const g = normalizeConfig({ gallery: { screen_spacing: -5, movement_speed: 'fast', corridor_width: 1e9, manual_speed: 0 }, projects: [{ title: 'x' }] }).gallery;
    expect(g.screenSpacing).toBe(8);
    expect(g.movementSpeed).toBe(1.15);
    expect(g.corridorWidth).toBe(30);
    expect(g.manualSpeed).toBe(0.001);
    expect(g.looping).toBe(true);
    expect(g.autoMovement).toBe(true);
  });

  it('skips non-object projects and fills missing fields; status stays optional', () => {
    const cfg = normalizeConfig({ projects: [null, 'oops', { title: 'Only title' }, { title: 'T', technologies: 'nope', status: 'Live' }] });
    expect(cfg.projects).toHaveLength(2);
    expect(cfg.projects[0]).toMatchObject({ category: 'PROJECT', description: '', technologies: [], status: '' });
    expect(cfg.projects[1].technologies).toEqual([]);
    expect(cfg.projects[1].status).toBe('Live');
  });

  it('respects looping:false and auto_movement:false', () => {
    const cfg = normalizeConfig({ gallery: { looping: false, auto_movement: false }, projects: [{ title: 'x' }] });
    expect(cfg.gallery.looping).toBe(false);
    expect(cfg.gallery.autoMovement).toBe(false);
  });

  describe('gallery.scroll_direction', () => {
    const cfg = (g) => normalizeConfig({ gallery: g, projects: [{ title: 'x' }] }).gallery.scrollDownForward;
    it('defaults to true when missing (existing behaviour preserved)', () => {
      expect(cfg({})).toBe(true);
      expect(normalizeConfig({ projects: [{ title: 'x' }] }).gallery.scrollDownForward).toBe(true);
    });
    it('accepts true and false', () => { expect(cfg({ scroll_direction: true })).toBe(true); expect(cfg({ scroll_direction: false })).toBe(false); });
    it('accepts the strings "true"/"false" (case-insensitive)', () => { expect(cfg({ scroll_direction: 'FALSE' })).toBe(false); expect(cfg({ scroll_direction: ' true ' })).toBe(true); });
    it('rejects anything else with a warning and falls back to true', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      for (const bad of ['yes', 0, 1, [], {}, 'down']) expect(cfg({ scroll_direction: bad })).toBe(true);
      expect(warn).toHaveBeenCalledTimes(6);
      expect(warn.mock.calls[0][0]).toMatch(/scroll_direction/);
      warn.mockRestore();
    });
    it('the shipped projects.yml sets it explicitly to true', async () => {
      const { readFileSync } = await import('node:fs');
      const yaml = (await import('js-yaml')).default;
      const doc = yaml.load(readFileSync(new URL('../public/config/projects.yml', import.meta.url), 'utf8'));
      expect(doc.gallery.scroll_direction).toBe(true);
    });
  });

  describe('images (logo_image and project image)', () => {
    it('resolves paths from public/ and leaves absolute URLs alone', () => {
      expect(resolveAssetUrl('/assets/a.png')).toBe('/assets/a.png');
      expect(resolveAssetUrl('assets/a.png')).toBe('/assets/a.png');
      expect(resolveAssetUrl('./assets/a.png')).toBe('/assets/a.png');
      expect(resolveAssetUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
      expect(resolveAssetUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
      expect(resolveAssetUrl('/a.png', '/portfolio/')).toBe('/portfolio/a.png'); // sub-folder deployments (Vite base)
      expect(resolveAssetUrl('/a.png', '/portfolio')).toBe('/portfolio/a.png');
      for (const empty of ['', '   ', undefined, null, 5]) expect(resolveAssetUrl(empty)).toBe('');
    });
    it('exposes imageUrl / logoImageUrl; both default to empty (placeholder / text logo)', () => {
      const c = normalizeConfig({ website: { logo_image: '/assets/logo.png' }, projects: [{ title: 'A', image: '/assets/projects/a.png' }, { title: 'B' }] });
      expect(c.website.logoImageUrl).toBe('/assets/logo.png');
      expect(c.projects.map((p) => p.imageUrl)).toEqual(['/assets/projects/a.png', '']);
      expect(normalizeConfig({ projects: [{ title: 'x' }] }).website.logoImageUrl).toBe('');
    });
  });
});
