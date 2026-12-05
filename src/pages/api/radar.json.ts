import type { APIRoute } from 'astro';
import { loadRadar } from '../../lib/radar';

/** Rust modernization radar summary, coverage matrix, replacements, and gaps. */
export const GET: APIRoute = async () => {
  const radar = await loadRadar();
  const body = { generatedAt: new Date().toISOString(), ...radar };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
};
