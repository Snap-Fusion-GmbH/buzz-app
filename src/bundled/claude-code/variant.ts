// An agent type that runs on Buzz's Claude runtime: Claude itself, and types
// such as BootLoops that add tools, a prompt section and gates to the same
// sessions. Each registers from the Claude plugin, so it shares Claude's
// setup, credentials and process grants.
import type { AddedTool } from "../../buzz-mcp/session-tools";
import type { DefinedIcon } from "../../shared/design-system/icons/createDecorativeIcon";
import type { Config } from "./runtime";

export type ClaudeVariant = Readonly<{
  typeId: string;
  title: string;
  icon: DefinedIcon;
  description: string;
  defaults: Config;
  /** Claude's own type only: protected agents, execution targets, catalog
   * sharing and its skills folder. */
  claude: boolean;
  /** Tools its sessions get besides those plugins add to every session. */
  tools?: () => readonly AddedTool[];
  /** A system prompt section for its sessions, read at each launch. */
  section?: () => string;
  /** Answers a native hook before plugins' handlers do: an output ends the
   * dispatch, `undefined` passes the event on. */
  hook?: (
    event: string,
    input: unknown,
  ) => Promise<Record<string, unknown> | undefined>;
  /** Waits, within a turn's deadline, for what its sessions need. */
  ready?: (signal: AbortSignal) => Promise<void>;
}>;
