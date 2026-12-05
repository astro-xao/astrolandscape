# astrolandscape-search

Search **[AstroLandscape — Mapping the Astronomy Software Ecosystem](https://landscape.huxulm.dev)** from your terminal or your AI assistant. AstroLandscape is a curated, bilingual (English/中文) catalogue of astronomy software. Each open-source project has a 0–100 health score computed from its public GitHub activity.

Requires Node.js 22+.

## Terminal

```sh
npx astrolandscape-search "plate solving" --language Python
npx astrolandscape-search 导星 --lang zh
npx astrolandscape-search "" --category simulation --min-health 70   # filter only, sorted by health
npx astrolandscape-search get astropy                                # full record with health breakdown
npx astrolandscape-search categories                                 # ids for --category
npx astrolandscape-search alternatives sofa --rust-only              # modern/Rust replacements for a project
npx astrolandscape-search gaps --limit 5                             # auto-ranked legacy & non-OSI Rust gaps
```

Options: `--category <id|id/sub>`, `--language <name>`, `--min-health <0-100>`, `--source open|available|closed`, `--limit <n>`, `--json`, `--lang en|zh`, `--offline`.

The catalogue (`/api/projects.json`) is cached in your OS cache directory and revalidated with ETag, so repeated calls are fast. They also work offline once the catalogue has been fetched.

## MCP server

Add to your MCP client configuration (Claude Desktop, Claude Code, Cursor…):

```json
{
  "mcpServers": {
    "astrolandscape": { "command": "npx", "args": ["-y", "astrolandscape-search", "mcp"] }
  }
}
```

For Claude Code: `claude mcp add astrolandscape -- npx -y astrolandscape-search mcp`.

Tools: `search_projects` (query plus filters), `get_project` (by slug), `list_categories`, `find_alternatives` (modern/Rust replacements for a slug), and `rust_gaps` (auto-ranked legacy & non-OSI Rust gaps).

## Agent skill

```sh
npx astrolandscape-search install            # → ~/.claude/skills/astrolandscape/SKILL.md
npx astrolandscape-search install --dir ./.claude/skills/astrolandscape
```

The skill tells the agent when to search the landscape and how to read health scores.

## Environment

- `ASTROLANDSCAPE_URL`: data source. Defaults to `https://landscape.huxulm.dev`. A local directory containing `api/projects.json` also works.
- `ASTROLANDSCAPE_CACHE`: cache directory.

MIT licensed. Data: https://landscape.huxulm.dev/api/projects.json
