import type { APIRoute } from 'astro';
import { loadLandscape } from '../../lib/data';

export const GET: APIRoute = async () => {
  const { categories } = await loadLandscape();
  return new Response(JSON.stringify({ categories }), { headers: { 'Content-Type': 'application/json' } });
};
