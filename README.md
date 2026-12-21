# pi-config-template

Sanitized Pi (`~/.pi/agent`) configuration template designed to be copied onto another machine and pointed at a **single private endpoint**.

No credentials, transcripts, runtime databases, or machine-specific paths are included.

## What's included

- `settings.json` — packages, UI/behavior settings, `piBetterHarness` (managed subagents + tier policy), and `permissionGate` config
- `models.json.example` — template for a single private OpenAI-compatible provider (uses a `!pass` command ref instead of a literal key)
- `agents/settings.json` — role defaults (`explorer`, `researcher`, `developer`, `product-manager`, `reviewer`, `architect`, `supervisor`, `writer`)
- `agents/agents/*.md` — custom named agents (`builder`, `code-explorer`, `planner`, `reviewer`, `web-researcher`)
- `extensions/gate-control.ts` — `/gate` TUI command wrapping `@johansja/pi-permission-gate`
- `extensions/compiled-pi-argv.ts` — workaround for compiled (`/$bunfs/`) Pi binaries; harmless on normal installs
- `AGENTS.md` — global agent instructions (the `tasks` section is specific to an Omarchy desktop bar CLI; remove it if unused)
- `npm/package.json` + `npm/package-lock.json` — pinned extension dependencies

### Intentionally excluded

- `auth.json` (secrets)
- `web-search.json` (public search provider config)
- `sessions/`, `subagents/`, `*.sqlite*`, `server/`, `trust.json`, `models-store.json`, `pi-permission-gate.jsonl`
- Omarchy symlinks (`extensions/omarchy`, `skills/omarchy*`)

## Setup on the target machine

1. Copy the files into `~/.pi/agent/`:

   ```bash
   mkdir -p ~/.pi/agent
   cp -r AGENTS.md settings.json agents extensions npm ~/.pi/agent/
   cp models.json.example ~/.pi/agent/models.json
   ```

2. Edit `~/.pi/agent/models.json` with your private endpoint URL, provider name, model ID, and auth command (or env var).

3. Replace `__PROVIDER__` and `__MODEL__` across the copied config:

   ```bash
   PROVIDER=private
   MODEL=your-model-id
   grep -rlE '__PROVIDER__|__MODEL__' ~/.pi/agent/settings.json ~/.pi/agent/agents | \
     xargs sed -i "s/__PROVIDER__/$PROVIDER/g; s/__MODEL__/$MODEL/g"
   ```

4. Install the npm packages (or mirror/transfer them offline):

   ```bash
   cd ~/.pi/agent/npm && npm ci
   ```

## Notes for offline / private-endpoint environments

- `extensions/gate-control.ts` loads `@johansja/pi-permission-gate` directly from `~/.pi/agent/npm/node_modules/@johansja/pi-permission-gate/pi-permission-gate.ts`. Keep that package entry in `settings.json` with `"extensions": []` if you use `gate-control.ts`, otherwise gated tools (`bash`, `mcp*`) fail closed unless YOLO is enabled via `/gate yolo on`.
- `npm:pi-web-access` and `agents/agents/web-researcher.md` assume web search access; remove them if the target has no search endpoint.
- To switch the permission-gate classifier model live inside Pi, run `/gate model <provider/id>`.
