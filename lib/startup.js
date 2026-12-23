import { randomUUID } from "node:crypto";
import { Context } from "@deepseek-ai/cordis";
import { SessionId } from "@deepseek-ai/dsh-session";
import { Command } from "commander";
import { parseCmdline } from "@deepseek-ai/dsh-cmdline";

// src/startup.ts
/**
* TUI command-line intake: parses the app arguments the dsh launcher hands
* over, mints or resumes the root agent's session identity, and provides the
* `tuiStartup` service the tui row injects.
* @module @brianynwu/dsh-tui/startup
*/
/** Service key under which the parsed TUI launch options are provided. */
const TUI_STARTUP_SERVICE = "tuiStartup";
const name = "tui-startup";
const inject = ["cmdlineArgs"];
/**
* Build the TUI command grammar, then provide the {@link TuiStartup} service:
* the tui row creates or resumes its root agent under that identity, and the
* renderer expands its `sessionId` into the config-driven exit resume-hint. On
* `--help` or a usage error nothing is provided, so the dependent rows never
* activate and the process exits through the cmdline exit seam.
* @param ctx - plugin context with `cmdlineArgs` injected
*/
function apply(ctx) {
	const program = new Command().name("dsh --profile tui").description("Interactive terminal session over the DeepSeek Harness base").helpOption("-h, --help").option("--resume <session>", "resume a persisted session by id");
	program.action(() => {
		const options = program.opts();
		const resume = options.resume?.trim();
		if (options.resume !== void 0 && (resume === void 0 || resume === "")) {
			program.error("dsh --profile tui: --resume requires a non-empty session id");
			return;
		}
		const startup = resume === void 0 ? {
			sessionId: SessionId(`main-session-${randomUUID()}`),
			resume: false
		} : {
			sessionId: SessionId(resume),
			resume: true
		};
		ctx.provide(TUI_STARTUP_SERVICE, startup);
		installResumeHost(ctx);
	});
	parseCmdline(ctx, program);
}
/**
* Provide the in-place `/resume` handoff when the platform supports it: the
* selected session re-enters through this same intake by re-execing the dsh
* entry with a normalized `--resume` flag. Without `process.execve` or a known
* entry, sessions stay selectable but not resumable in place.
* @param ctx - plugin context whose root fiber owns the whole app tree.
*/
function installResumeHost(ctx) {
	const entry = process.argv[1];
	const execve = process.execve?.bind(process);
	if (entry === void 0 || execve === void 0) return;
	const baseArgs = [];
	const argv = process.argv.slice(2);
	for (let index = 0; index < argv.length; index++) {
		const arg = argv[index];
		if (arg === void 0 || arg.startsWith("--resume=")) continue;
		if (arg === "--resume") {
			index++;
			continue;
		}
		baseArgs.push(arg);
	}
	ctx.provide("tuiResumeHost", { async handoff(sessionId, cwd) {
		try {
			process.chdir(cwd);
		} catch (error) {
			throw new Error(`dsh-tui: cannot resume in "${cwd}": ${String(error)}`);
		}
		try {
			await ctx[Context.root].fiber.dispose();
			execve(process.execPath, [
				process.execPath,
				...process.execArgv,
				entry,
				...baseArgs,
				`--resume=${sessionId}`
			], process.env);
			throw new Error("process replacement returned unexpectedly");
		} catch (error) {
			process.stderr.write(`dsh-tui: resume handoff failed after terminal release: ${String(error)}\n`);
			process.exit(1);
		}
	} });
}

export { TUI_STARTUP_SERVICE, apply, inject, name };