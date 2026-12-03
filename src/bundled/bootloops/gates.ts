// The BootLoops gates, answered as Claude's native hook output: long engine
// runs go through Turnstile, msolve through its capped wrapper, edited Python
// passes the mpmath dps linter, and a workspace's claims spec re-emits
// cleanly before the agent stops.
import type { GateMode, StepResult } from "./toolkit";

type Step = (step: string, args: readonly string[]) => Promise<StepResult>;
type HookOutput = Record<string, unknown>;

/** Engines whose runs can take a shared machine's memory for hours. */
const LONG_RUNS = new Set([
  "kira",
  "firefly",
  "amflow_cli",
  "run_msolve_capped.sh",
]);
/** Commands that run the next word as the program. */
const WRAPPERS = new Set([
  "command",
  "env",
  "exec",
  "ionice",
  "nice",
  "nohup",
  "stdbuf",
  "sudo",
  "taskset",
  "time",
  "timeout",
]);
const EDITS = new Set(["Edit", "MultiEdit", "Write"]);

const basename = (word: string) => word.slice(word.lastIndexOf("/") + 1);

/** The program each simple command of a shell line runs, past variable
 * assignments and wrappers such as `nice -n 5` or `timeout 600`. */
function programs(command: string) {
  return command
    .split(/\|\||&&|[;|&\n()]/)
    .map((segment) => {
      const words = segment.trim().split(/\s+/).filter(Boolean);
      let index = 0;
      while (index < words.length) {
        const word = words[index] as string;
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) index += 1;
        else if (WRAPPERS.has(basename(word))) {
          index += 1;
          while (
            index < words.length &&
            /^(-|[\d.,:]+[smhd]?$)/.test(words[index] as string)
          )
            index += 1;
        } else return basename(word);
      }
      return undefined;
    })
    .filter((word): word is string => word !== undefined);
}

/** What a shell command breaks of the shared-machine rules, one line each.
 * Turnstile is Linux-only, so elsewhere only the msolve cap applies. */
export function commandFindings(command: string, linux: boolean) {
  const run = programs(command);
  const findings: string[] = [];
  if (run.includes("msolve"))
    findings.push(
      "Run msolve through tools/dipstick/run_msolve_capped.sh with MSOLVE_CAP_GB set, never bare.",
    );
  const long = run.find((program) => LONG_RUNS.has(program));
  if (linux && long && !run.includes("turnstile_run.sh"))
    findings.push(
      `Start ${long} through ops/turnstile/turnstile_run.sh --lane NAME --est-rss GB -- ..., so it is admitted against the machine's memory and CPU ledgers.`,
    );
  return findings;
}

const text = (lines: readonly string[]) => `BootLoops gate: ${lines.join(" ")}`;
const tail = (result: StepResult) =>
  (result.stdout.trim() || result.stderr.trim()).slice(-4_000);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/** The gates as a native hook handler: an output for the events they act
 * on, `undefined` otherwise. */
export function bootloopsGates(
  step: Step,
  mode: () => GateMode,
  linux: boolean,
) {
  return async (
    event: string,
    raw: unknown,
  ): Promise<HookOutput | undefined> => {
    const input = record(raw);
    const tool = String(input.tool_name ?? "");
    const toolInput = record(input.tool_input);
    if (tool === "Bash" && typeof toolInput.command === "string") {
      const findings = commandFindings(toolInput.command, linux);
      if (!findings.length) return undefined;
      if (event === "PreToolUse" && mode() === "block")
        return {
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: text(findings),
          },
        };
      if (event === "PostToolUse" && mode() === "warn")
        return {
          hookSpecificOutput: {
            hookEventName: "PostToolUse",
            additionalContext: text(findings),
          },
        };
      return undefined;
    }
    if (event === "PostToolUse" && EDITS.has(tool)) {
      const file = toolInput.file_path;
      if (typeof file !== "string" || !file.endsWith(".py")) return undefined;
      const lint = await step("lint", [file]);
      if (lint.code !== 1) return undefined;
      const finding = text([
        `the mpmath dps linter found import-time precision hazards in ${file}:\n${tail(lint)}`,
      ]);
      return mode() === "block"
        ? { decision: "block", reason: finding }
        : {
            hookSpecificOutput: {
              hookEventName: "PostToolUse",
              additionalContext: finding,
            },
          };
    }
    // Once per stop: the agent then fixes the claims or says which quoted
    // numbers are unverified, and its next stop is let through.
    if (
      event === "Stop" &&
      !input.stop_hook_active &&
      typeof input.cwd === "string"
    ) {
      const claims = await step("claims", [input.cwd]);
      if (claims.code !== 1 && claims.code !== 2) return undefined;
      return {
        decision: "block",
        reason: text([
          `emitall does not re-emit the quoted numbers in claims.emitall.json:\n${tail(claims)}\nFix the receipts or the spec, or state plainly which quoted numbers are unverified.`,
        ]),
      };
    }
    return undefined;
  };
}
