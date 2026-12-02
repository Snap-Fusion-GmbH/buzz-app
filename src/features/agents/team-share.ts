// A team as one file: its name and instructions, the agents that work in it
// with the settings a person would otherwise set by hand, and a folder name
// for their workspace. Built from the same allowlist as an exported agent:
// no key, memory, environment or absolute path crosses this boundary.
import {
  sessionScope as readScope,
  type SessionScope,
} from "../agent-harness/session-scope";
import {
  MAX_JSON_BYTES,
  checkText,
  credentialLike,
  readParts,
  shareable,
  snapshotParts,
  type SharedDefinition,
} from "./agent-share";
import { object } from "./catalog-envelope";
import type { Agent, Agents, RegisteredAgentType, Team } from "./service";

const FORMAT = "buzz-team-snapshot";
/** As many agents as a team mention expands to. */
const MAX_AGENTS = 32;
/** One folder under the importer's home: never a path. */
const FOLDER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}[A-Za-z0-9_-]$|^[A-Za-z0-9]$/;
const EFFORT = /^[a-z]{1,16}$/;
/** How often a rate-limited team save is tried, and the longest wait. */
const SAVE_ATTEMPTS = 6;
const MAX_WAIT_SECONDS = 60;
const SETTLE_SECONDS = 5;
const SCOPES: readonly SessionScope[] = ["thread", "channel", "community"];

export type TeamFileAgent = Readonly<{
  shared: SharedDefinition;
  /** Its thinking level, as its harness names it; absent is the model's own. */
  effort?: string;
  sessionScope?: SessionScope;
  /** False for an agent that works beside the team without its instructions,
   * such as a reviewer the members must not share context with. */
  member: boolean;
}>;
export type TeamFile = Readonly<{
  name: string;
  instructions: string;
  /** A folder name; every agent works in `~/<workspace>`. */
  workspace?: string;
  agents: readonly TeamFileAgent[];
}>;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

function check(file: TeamFile) {
  if (!file.name.trim()) throw new Error("The team has no name.");
  try {
    checkText(file.name, file.instructions);
  } catch (reason) {
    // `checkText` words its refusals for an agent.
    throw new Error(
      (reason instanceof Error ? reason.message : String(reason))
        .replace("Display name", "Team name")
        .replace("Agent instructions", "Team instructions"),
    );
  }
  if (file.workspace !== undefined && !FOLDER.test(file.workspace))
    throw new Error(
      "The workspace must be a folder name, not a path: letters, digits, dots, dashes and underscores.",
    );
  if (!file.agents.length || file.agents.length > MAX_AGENTS)
    throw new Error(`A team file holds 1 to ${MAX_AGENTS} agents.`);
  if (!file.agents.some((agent) => agent.member))
    throw new Error("The team has no members.");
  const names = file.agents.map((agent) => agent.shared.name);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice) throw new Error(`Two agents are named "${twice}".`);
  for (const { shared, effort } of file.agents)
    if (effort !== undefined && !EFFORT.test(effort))
      throw new Error(`"${shared.name}" has an invalid thinking level.`);
  if (
    [
      file.name,
      file.instructions,
      ...file.agents.flatMap(({ shared }) => [
        shared.name,
        shared.instructions,
        shared.model,
        shared.provider ?? "",
      ]),
    ].some(credentialLike)
  )
    throw new Error(
      "The team appears to contain a credential. Remove it before exporting or importing.",
    );
}

/** A buzz-team-snapshot v1 `.team.json`. */
export function teamSnapshotJson(file: TeamFile): string {
  check(file);
  return JSON.stringify(
    {
      format: FORMAT,
      version: 1,
      team: {
        name: file.name.trim(),
        instructions: file.instructions,
        ...(file.workspace && { workspace: file.workspace }),
      },
      agents: file.agents.map(({ shared, effort, sessionScope, member }) => ({
        ...snapshotParts(shared),
        ...(effort && { effort }),
        ...(sessionScope && { sessionScope }),
        member,
      })),
    },
    null,
    2,
  );
}

/** Reads a `.team.json`, refusing anything it would not write itself. */
export async function readTeamSnapshot(blob: Blob): Promise<TeamFile> {
  if (blob.size > MAX_JSON_BYTES)
    throw new Error("Team file exceeds the size limit.");
  let snapshot: Record<string, unknown> | undefined;
  try {
    snapshot = object(await blob.text());
  } catch {}
  if (!snapshot) throw new Error("Invalid team file JSON.");
  if (snapshot.format !== FORMAT)
    throw new Error(
      snapshot.format === "buzz-agent-snapshot"
        ? "This file holds one agent. Use Import an agent."
        : "Unsupported team file format.",
    );
  if (snapshot.version !== 1) throw new Error("Unsupported team file version.");
  const team = record(snapshot.team);
  const rows = Array.isArray(snapshot.agents) ? snapshot.agents : [];
  const file: TeamFile = {
    name: typeof team.name === "string" ? team.name.trim() : "",
    instructions:
      typeof team.instructions === "string" ? team.instructions : "",
    ...(team.workspace !== undefined && { workspace: String(team.workspace) }),
    agents: rows.map((row) => {
      const entry = record(row);
      if (
        entry.sessionScope !== undefined &&
        !SCOPES.includes(entry.sessionScope as SessionScope)
      )
        throw new Error("An agent has an unknown session scope.");
      return {
        shared: readParts(entry),
        ...(entry.effort !== undefined && { effort: String(entry.effort) }),
        ...(entry.sessionScope !== undefined && {
          sessionScope: readScope(entry.sessionScope),
        }),
        member: entry.member !== false,
      };
    }),
  };
  check(file);
  return file;
}

/** What exporting `team` writes: its members as they are on this device.
 * Agents that work beside a team belong to no team here, so an export has
 * members only. */
export function teamFile(
  team: Team,
  saved: readonly Agent[],
  types: readonly RegisteredAgentType[],
): TeamFile {
  const folders = new Set<string | undefined>();
  const agents = team.members.map((pubkey): TeamFileAgent => {
    const agent = saved.find((candidate) => candidate.pubkey === pubkey);
    if (!agent)
      throw new Error(
        "A member is not on this device. Export the team where all its agents are.",
      );
    const type = types.find((candidate) => candidate.key === agent.type);
    const carry = type?.carry?.(agent.config) ?? {};
    const effort = record(agent.config).effort;
    const folder = /^~\/([^/]+)\/?$/.exec(carry.workspace?.trim() ?? "")?.[1];
    folders.add(folder && FOLDER.test(folder) ? folder : undefined);
    return {
      shared: shareable(agent, type),
      ...(typeof effort === "string" && effort && { effort }),
      ...(carry.sessionScope && { sessionScope: carry.sessionScope }),
      member: true,
    };
  });
  // A folder name travels only when every member works in that one folder.
  const [workspace] = folders.size === 1 ? [...folders] : [];
  const file = {
    name: team.name,
    instructions: team.instructions,
    ...(workspace && { workspace }),
    agents,
  };
  check(file);
  return file;
}

type Planned = Readonly<{
  entry: TeamFileAgent;
  type: RegisteredAgentType;
  config: unknown;
}>;

/** The type and starting settings each agent of `file` imports with. Throws,
 * before anything is made, when this computer has no harness for one. */
export function planTeamImport(
  file: TeamFile,
  types: readonly RegisteredAgentType[],
): readonly Planned[] {
  return file.agents.map((entry) => {
    for (const type of types) {
      const config = type.importShared?.(entry.shared);
      if (config === undefined) continue;
      return {
        entry,
        type,
        // Thinking level is a standard settings key of every type.
        config: entry.effort
          ? { ...record(config), effort: entry.effort }
          : config,
      };
    }
    throw new Error(
      `Nothing was imported: no harness on this computer runs "${entry.shared.name}" (${entry.shared.runtime || "unknown runtime"}).`,
    );
  });
}

export type TeamImport = Readonly<{
  created: readonly Agent[];
  /** The saved team; absent when `problem` says why it was not saved. */
  team?: Team;
  /** What stopped the import after agents were made. They are kept. */
  problem?: string;
  /** Settings that did not arrive as the file states them. */
  notes: readonly string[];
}>;

/** Whether `agent`'s model offers `effort`; undefined when it cannot tell. */
async function offers(type: RegisteredAgentType, agent: Agent, effort: string) {
  try {
    const offered = await type.models?.(agent);
    const wanted = record(agent.config).model || offered?.current;
    const model = offered?.models.find((candidate) => candidate.id === wanted);
    return model?.efforts.some((level) => level.id === effort);
  } catch {
    return undefined;
  }
}

/** Makes every agent of `file`, each with a new key, then its team. A
 * computer that cannot run one of them is refused before anything is made;
 * a failure after that keeps what exists and says what is missing. */
export async function importTeam(
  agents: Pick<Agents, "port" | "saveTeam" | "snapshot">,
  file: TeamFile,
  types: readonly RegisteredAgentType[],
  wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
): Promise<TeamImport> {
  const plan = planTeamImport(file, types);
  const created: Agent[] = [];
  const members: string[] = [];
  const notes: string[] = [];
  const workspace = file.workspace && `~/${file.workspace}`;
  for (const { entry, type, config } of plan) {
    const { shared, effort, sessionScope } = entry;
    let agent: Agent;
    try {
      ({ agent } = await agents.port({
        source: "shared",
        type: type.key,
        name: shared.name,
        ...(shared.picture && { picture: shared.picture }),
        instructions: shared.instructions,
        config,
        ...(workspace && { workspace }),
        ...(sessionScope && { sessionScope }),
      }));
    } catch (reason) {
      return {
        created,
        notes,
        problem: `"${shared.name}" could not be created, so the team was not saved: ${reason instanceof Error ? reason.message : String(reason)}`,
      };
    }
    created.push(agent);
    if (entry.member) members.push(agent.pubkey);
    const kept = type.carry?.(agent.config) ?? {};
    if (workspace && kept.workspace !== workspace)
      notes.push(`${shared.name} does not work in ${workspace}.`);
    if (sessionScope && kept.sessionScope !== sessionScope)
      notes.push(`${shared.name} did not take its session scope.`);
    if (effort) {
      const offered = await offers(type, agent, effort);
      if (offered === false)
        notes.push(
          `${shared.name}: its model has no "${effort}" thinking level and will use its own default.`,
        );
      else if (offered === undefined)
        notes.push(
          `${shared.name}: could not confirm its "${effort}" thinking level. Check its settings.`,
        );
    }
  }
  // Making the agents may have used up the relay's write quota. A team save
  // that stops for that says when to try again; the same id continues it.
  const id = crypto.randomUUID();
  for (let attempt = 1; ; attempt++) {
    const opened = agents.snapshot().teams.find((team) => team.id === id);
    try {
      const team = await agents.saveTeam({
        ...(opened?.revision ? { id, opened } : { draft: id }),
        name: file.name,
        instructions: file.instructions,
        members,
      });
      return { created, team, notes };
    } catch (reason) {
      const text = reason instanceof Error ? reason.message : String(reason);
      // The relay's own refusal, this app holding requests back after one,
      // or the new agents not yet being known where the team is saved.
      const hint =
        /(?:rate-limited:|Relay requests paused;).*?retry in (\d+)s/.exec(
          text,
        )?.[1];
      const seconds = hint
        ? Number(hint)
        : text.includes("try again shortly")
          ? SETTLE_SECONDS
          : 0;
      if (seconds > 0 && attempt < SAVE_ATTEMPTS) {
        await wait((Math.min(seconds, MAX_WAIT_SECONDS) + 1) * 1000);
        continue;
      }
      return {
        created,
        notes,
        problem: `The agents were created, but the team was not saved: ${text}`,
      };
    }
  }
}
