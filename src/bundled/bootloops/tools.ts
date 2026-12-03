// The tools BootLoops sessions get beside Buzz's: the toolkit's index and
// guides, battery commands, and Turnstile's state. Batteries themselves run in
// the agent's shell, where the gates see them.
import type { AddedTool } from "../../buzz-mcp/session-tools";
import type { StepResult } from "./toolkit";

type Step = (step: string, args: readonly string[]) => Promise<StepResult>;

const NO_ARGUMENTS = {
  type: "object",
  properties: {},
  additionalProperties: false,
} as const;
const PACKAGE = {
  type: "object",
  properties: {
    package: {
      type: "string",
      description:
        "A package folder name from bootloops_index, such as emitall.",
    },
  },
  required: ["package"],
  additionalProperties: false,
} as const;

export function bootloopsTools(step: Step): readonly AddedTool[] {
  const answer = async (name: string, args: readonly string[]) => {
    const result = await step(name, args);
    if (result.code !== 0)
      throw new Error(result.stderr.trim() || `bootloops ${name} failed`);
    return result.stdout;
  };
  const named = (args: Record<string, unknown>) => {
    if (typeof args.package !== "string") throw new Error("Name a package");
    return [args.package];
  };
  return [
    {
      name: "bootloops_index",
      description:
        "The BootLoops package index: what each instrument does and its verification class. Read it before choosing an instrument.",
      inputSchema: NO_ARGUMENTS,
      call: () => answer("index", []),
    },
    {
      name: "bootloops_guide",
      description:
        "A BootLoops package's guide: when to use it, how to run it, its acceptance gates and known hazards.",
      inputSchema: PACKAGE,
      call: (_client, _context, args) => answer("guide", named(args)),
    },
    {
      name: "bootloops_battery",
      description:
        "The shell command that runs a BootLoops package's acceptance battery. Run it in your shell.",
      inputSchema: PACKAGE,
      call: (_client, _context, args) => answer("battery", named(args)),
    },
    {
      name: "bootloops_turnstile_status",
      description:
        "Turnstile's read-only state on this machine: the token holder, waiting jobs and the memory and CPU ledgers. Check it before starting a long engine run.",
      inputSchema: NO_ARGUMENTS,
      call: () => answer("turnstile-status", []),
    },
  ];
}
