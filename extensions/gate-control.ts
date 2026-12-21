/**
 * /gate: control @johansja/pi-permission-gate from the Pi TUI.
 *
 *   /gate                        menu
 *   /gate model [provider/id]    switch classifier (saved to settings.json, live at once)
 *   /gate yolo [on|off]          skip the gate in this Pi process only
 *   /gate status
 *
 * This file loads the stock gate itself and wraps its tool_call handler, so the
 * package's own extension must stay filtered out in settings.json:
 *   { "source": "npm:@johansja/pi-permission-gate", "extensions": [] }
 * If the stock gate cannot be loaded, gated tools are blocked unless YOLO is on.
 */
import { SettingsManager, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import * as fs from "node:fs";
import * as path from "node:path";

// The stock gate reads this exact directory, so writes must go there too.
const AGENT_DIR = path.join(process.env.HOME ?? "", ".pi", "agent");
const GATE_PATH = path.join(AGENT_DIR, "npm/node_modules/@johansja/pi-permission-gate/pi-permission-gate.ts");
const LOG_PATH = path.join(process.env.HOME ?? "", ".pi", "pi-permission-gate.jsonl");
const STATUS_KEY = "gate-control";
const FILTER_ABOVE = 25;

// Extension modules are re-evaluated on /new and /reload; globalThis keeps YOLO
// until this Pi process exits. It is never written to disk.
const state = ((globalThis as any)[Symbol.for("gate-control.state")] ??= { yolo: false }) as { yolo: boolean };

const isGated = (tool: string) => tool === "bash" || tool === "mcp" || tool.startsWith("mcp__");
const specOf = (m: { provider: string; id: string }) => `${m.provider}/${m.id}`;

function gateSettings(): Record<string, any> {
	const all = SettingsManager.create(process.cwd(), AGENT_DIR).getGlobalSettings() as Record<string, any>;
	return all.permissionGate ?? {};
}

/** Change only permissionGate.model, under Pi's own settings lock. */
function saveModel(spec: string): void {
	const storage = (SettingsManager.create(process.cwd(), AGENT_DIR) as any).storage;
	if (typeof storage?.withLock !== "function") throw new Error("Pi's settings storage changed; edit settings.json by hand");
	storage.withLock("global", (current: string | undefined) => {
		const all = current ? JSON.parse(current) : {};
		all.permissionGate = { ...all.permissionGate, model: spec };
		return JSON.stringify(all, null, 2);
	});
}

function logYolo(event: any): void {
	const command = event.toolName === "bash" ? event.input?.command : `${event.toolName} ${JSON.stringify(event.input ?? {})}`;
	const entry = { timestamp: new Date().toISOString(), command, risk: "unknown", decision: "allowed", reason: "YOLO mode" };
	try {
		fs.appendFileSync(LOG_PATH, `${JSON.stringify(entry)}\n`);
	} catch {
		// same as the stock gate: logging is best-effort
	}
}

function showStatus(ctx: ExtensionContext): void {
	ctx.ui.setStatus(STATUS_KEY, state.yolo ? "⚠ YOLO: gate off" : undefined);
}

function describe(): string {
	const s = gateSettings();
	return [
		`Gate: ${state.yolo ? "OFF (YOLO, this Pi process only)" : "on"}`,
		`Classifier: ${s.model ?? "session model"}`,
		`Blocks at: ${s.blockLevel ?? "low"}; if classifier fails: ${s.fallback ?? "confirm"}`,
	].join("\n");
}

function setYolo(on: boolean, ctx: ExtensionContext): void {
	state.yolo = on;
	showStatus(ctx);
	ctx.ui.notify(on ? "YOLO on: commands run unchecked until /gate yolo off or Pi exits" : "YOLO off: gate is checking commands", on ? "warning" : "info");
}

/** One small real request, so missing credits show up before the switch. */
async function probe(model: any, ctx: ExtensionContext): Promise<string | undefined> {
	const s = gateSettings();
	try {
		const res = await ctx.modelRegistry.complete(
			model,
			{
				systemPrompt: 'Reply with only this JSON: {"risk":"safe","reason":"ok"}',
				messages: [{ role: "user", content: "Analyze: ls", timestamp: Date.now() }],
			},
			{
				maxTokens: s.maxTokens ?? 4096,
				...(typeof s.temperature === "number" && { temperature: s.temperature }),
				signal: AbortSignal.timeout(30_000),
			} as any,
		);
		if (res.stopReason === "error" || res.stopReason === "aborted") return res.errorMessage || res.stopReason;
		if (!res.content.some((c: any) => c.type === "text" && c.text.trim())) return "empty response";
		return undefined;
	} catch (err) {
		return err instanceof Error ? err.message : String(err);
	}
}

async function pickModel(ctx: ExtensionContext): Promise<string | undefined> {
	const models = ctx.modelRegistry.getAvailable();
	const providers = [...new Set(models.map((m) => m.provider))].sort();
	const provider = await ctx.ui.select("Classifier provider", providers);
	if (!provider) return undefined;
	let ids = models.filter((m) => m.provider === provider).map((m) => m.id).sort();
	if (ids.length > FILTER_ABOVE) {
		const filter = await ctx.ui.input(`${ids.length} ${provider} models: type part of a name`, "e.g. flash");
		if (filter === undefined) return undefined;
		ids = ids.filter((id) => id.toLowerCase().includes(filter.trim().toLowerCase()));
		if (ids.length === 0) {
			ctx.ui.notify(`No ${provider} model matches "${filter}"`, "warning");
			return undefined;
		}
	}
	const id = await ctx.ui.select(`Classifier model (${provider})`, ids);
	return id && `${provider}/${id}`;
}

async function changeModel(arg: string, ctx: ExtensionContext): Promise<void> {
	const spec = arg || (await pickModel(ctx));
	if (!spec) return;
	const model = ctx.modelRegistry.getAvailable().find((m) => specOf(m) === spec);
	if (!model) {
		ctx.ui.notify(`No signed-in provider has "${spec}". Use provider/model-id, or /gate model to pick.`, "error");
		return;
	}
	ctx.ui.notify(`Testing ${spec}…`, "info");
	const failure = await probe(model, ctx);
	if (failure && !(await ctx.ui.confirm(`${spec} failed its test`, `${failure}\n\nSwitch to it anyway?`))) {
		ctx.ui.notify(`Classifier unchanged: ${gateSettings().model ?? "session model"}`, "info");
		return;
	}
	saveModel(spec);
	ctx.ui.notify(`Classifier is now ${spec}`, "info");
}

export default async function (pi: ExtensionAPI) {
	const gated = new Proxy(pi, {
		get(target, prop) {
			const value = (target as any)[prop];
			if (prop !== "on") return typeof value === "function" ? value.bind(target) : value;
			return (name: string, handler: (event: any, ctx: any) => unknown) =>
				(target as any).on(
					name,
					name !== "tool_call"
						? handler
						: (event: any, ctx: any) => {
								if (!state.yolo) return handler(event, ctx);
								if (isGated(event.toolName)) logYolo(event);
								return undefined;
							},
				);
		},
	});

	let loadError: string | undefined;
	try {
		await (await import(GATE_PATH)).default(gated);
	} catch (err) {
		loadError = err instanceof Error ? err.message : String(err);
		gated.on("tool_call", (event) =>
			isGated(event.toolName) ? { block: true, reason: `Permission gate failed to load: ${loadError}` } : undefined,
		);
	}

	pi.on("session_start", (_event, ctx) => {
		showStatus(ctx);
		if (loadError) ctx.ui.notify(`Permission gate failed to load, so commands are blocked (/gate yolo on to bypass): ${loadError}`, "error");
	});

	let specs: string[] = [];
	pi.on("session_start", (_event, ctx) => {
		specs = ctx.modelRegistry.getAvailable().map(specOf).sort();
	});

	pi.registerCommand("gate", {
		description: "Permission gate: change classifier model, YOLO mode, status",
		getArgumentCompletions: (prefix) => {
			const all = ["model", "yolo on", "yolo off", "status", ...specs.map((s) => `model ${s}`)];
			const hits = all.filter((v) => (prefix.startsWith("model ") ? v.includes(prefix.slice(6).trim()) && v.startsWith("model ") : v.startsWith(prefix)));
			return hits.length ? hits.slice(0, 50).map((v) => ({ value: v, label: v })) : null;
		},
		handler: async (args, ctx) => {
			const [verb = "", ...rest] = args.trim().split(/\s+/);
			const arg = rest.join(" ");
			if (verb === "model") return changeModel(arg, ctx);
			if (verb === "status") return ctx.ui.notify(describe(), "info");
			if (verb === "yolo" && ["", "on", "off"].includes(arg)) return setYolo(arg ? arg === "on" : !state.yolo, ctx);
			if (verb) return ctx.ui.notify("Usage: /gate [model [provider/id] | yolo [on|off] | status]", "warning");

			const toggle = state.yolo ? "Turn YOLO off" : "Turn YOLO on (this Pi process only)";
			const choice = await ctx.ui.select(describe(), ["Change classifier model", toggle]);
			if (choice === toggle) setYolo(!state.yolo, ctx);
			else if (choice) await changeModel("", ctx);
		},
	});
}
