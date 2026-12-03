import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import type { Hit } from '../lib.ts';

interface ManualEntry {
  name: string;
  source: 'open' | 'available' | 'closed';
  url: string;
  homepage?: string;
}

export function fromManual(): Hit[] {
  const entries = parse(readFileSync('scripts/seed/manual.yaml', 'utf8')) as ManualEntry[];
  return entries.map((e) => ({
    source: 'manual',
    url: e.url,
    name: e.name,
    homepage: e.homepage,
    closed: e.source === 'closed',
    available: e.source === 'available',
  }));
}
