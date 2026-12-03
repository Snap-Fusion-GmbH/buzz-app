import { expect, it } from "vitest";
import { bootloopsGates, commandFindings } from "./gates";
import type { GateMode, StepResult } from "./toolkit";

const result = (code: number, stdout = ""): StepResult => ({
  code,
  stdout,
  stderr: "",
});
/** Gates whose toolkit steps answer from `steps`, by step name. */
const gates = (
  mode: GateMode,
  steps: Record<string, StepResult> = {},
  linux = true,
) =>
  bootloopsGates(
    async (step) => steps[step] ?? result(0),
    () => mode,
    linux,
  );
const bash = (command: string) => ({
  tool_name: "Bash",
  tool_input: { command },
});

it.each([
  ["kira jobs.yaml", 1],
  ["cd run && nice -n 5 OMP_NUM_THREADS=8 kira jobs.yaml", 1],
  ["MSOLVE_CAP_GB=31 tools/dipstick/run_msolve_capped.sh -f sys.ms", 1],
  ["msolve -f sys.ms -o out", 1],
  [
    "ops/turnstile/turnstile_run.sh --lane a --est-rss 60 -- nice -n 5 kira jobs.yaml",
    0,
  ],
  ["python3 run_selftests.py kira-stack", 0],
  ["grep kira notes.md", 0],
])("finds %s breaking %i shared-machine rules", (command, count) => {
  expect(commandFindings(command, true)).toHaveLength(count);
});

it("asks for Turnstile only where it runs", () => {
  expect(commandFindings("kira jobs.yaml", false)).toEqual([]);
  expect(commandFindings("msolve -f sys.ms", false)).toHaveLength(1);
});

it("refuses an ungated long run when blocking, and reports it when warning", async () => {
  const run = bash("kira jobs.yaml");
  expect(await gates("block")("PreToolUse", run)).toMatchObject({
    hookSpecificOutput: { permissionDecision: "deny" },
  });
  expect(await gates("warn")("PreToolUse", run)).toBeUndefined();
  expect(await gates("warn")("PostToolUse", run)).toMatchObject({
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: expect.any(String),
    },
  });
  const wrapped = bash(
    "ops/turnstile/turnstile_run.sh --lane a --est-rss 60 -- kira jobs.yaml",
  );
  expect(await gates("block")("PreToolUse", wrapped)).toBeUndefined();
});

it("reports precision hazards in edited Python, and only there", async () => {
  const findings = { lint: result(1, "run.py:3: mpf at import before dps") };
  const edit = { tool_name: "Edit", tool_input: { file_path: "/w/run.py" } };
  expect(await gates("block", findings)("PostToolUse", edit)).toEqual({
    decision: "block",
    reason: expect.stringContaining("mpf at import before dps"),
  });
  expect(await gates("block")("PostToolUse", edit)).toBeUndefined();
  expect(
    await gates("block", findings)("PostToolUse", {
      tool_name: "Write",
      tool_input: { file_path: "/w/notes.md" },
    }),
  ).toBeUndefined();
});

it("holds one stop while quoted numbers do not re-emit", async () => {
  const drift = { claims: result(1, "C1 quoted 0.69 emitted 0.68") };
  const stop = { hook_event_name: "Stop", cwd: "/w" };
  expect(await gates("warn", drift)("Stop", stop)).toEqual({
    decision: "block",
    reason: expect.stringContaining("C1 quoted 0.69 emitted 0.68"),
  });
  expect(
    await gates("warn", drift)("Stop", { ...stop, stop_hook_active: true }),
  ).toBeUndefined();
  expect(await gates("warn")("Stop", stop)).toBeUndefined();
});
