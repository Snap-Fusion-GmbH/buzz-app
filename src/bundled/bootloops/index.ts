// BootLoops agents: Claude sessions working with the BootLoops scientific
// toolkit, which Buzz installs at a pinned revision. They run on the Claude
// plugin's runtime with the toolkit's tools, a protocol section and gates.
// The gates are hook callbacks, which protected sessions do not run, so
// BootLoops agents cannot be protected.
import type { Context } from "@deepseek-ai/cordis";
import { createElement } from "react";
import type { AgentStore } from "../../features/agents/store";
import { BootLoopsLogoIcon } from "../../shared/design-system/icons";
import type { Spawn } from "../claude-code/claude";
import { DEFAULT_CONFIG } from "../claude-code/runtime";
import type { ClaudeVariant } from "../claude-code/variant";
import { bootloopsGates } from "./gates";
import section from "./section.md?raw";
import { BootLoopsToolkit } from "./toolkit";
import { ToolkitSettings } from "./ToolkitSettings";
import { bootloopsTools } from "./tools";

export const BOOTLOOPS_TYPE_ID = "bootloops";

export function bootloopsVariant(
  ctx: Context,
  spawn: Spawn | undefined,
  storage: AgentStore,
): ClaudeVariant {
  const toolkit = new BootLoopsToolkit(spawn, storage);
  const step = (name: string, args: readonly string[]) =>
    toolkit.run(name, args);
  ctx.settingsCards.register({
    id: "bootloops",
    title: "BootLoops",
    icon: BootLoopsLogoIcon,
    group: "Plugins",
    component: () => createElement(ToolkitSettings, { toolkit }),
  });
  const tools = bootloopsTools(step);
  const gates = bootloopsGates(
    step,
    toolkit.gates,
    /Linux/i.test(navigator.platform),
  );
  return {
    typeId: BOOTLOOPS_TYPE_ID,
    title: "BootLoops",
    icon: BootLoopsLogoIcon,
    description:
      "Claude with the BootLoops scientific toolkit and its result checks. Each thread it is mentioned in is one continuing session.",
    defaults: { ...DEFAULT_CONFIG, workspace: "~/BootLoops" },
    claude: false,
    tools: () => tools,
    section: () => {
      const { path } = toolkit.snapshot();
      return path
        ? `<bootloops>\n${section.replaceAll("{{toolkit}}", path).trim()}\n</bootloops>`
        : "";
    },
    hook: gates,
    ready: (signal) => toolkit.installed(signal),
  };
}
