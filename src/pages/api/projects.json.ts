import type { APIRoute } from 'astro';
import { loadLandscape } from '../../lib/data';

/** Full catalogue with health scores. Data source for `astrolandscape-search`. */
export const GET: APIRoute = async () => {
  const { projects } = await loadLandscape();
  const body = { generatedAt: new Date().toISOString(), count: projects.length, projects };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
};
