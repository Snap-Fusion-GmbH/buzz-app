import { expect, it, vi } from "vitest";
import type { Agent, Agents, RegisteredAgentType, Team } from "./service";
import {
  importTeam,
  readTeamSnapshot,
  teamFile,
  teamSnapshotJson,
  type TeamFile,
} from "./team-share";

const shared = (name: string, runtime = "echo") => ({
  name,
  model: "big",
  runtime,
  instructions: `You are ${name}.`,
});
const file: TeamFile = {
  name: "Research",
  instructions: "Work together.",
  workspace: "research-team",
  agents: [
    {
      shared: shared("Lead"),
      effort: "high",
      sessionScope: "channel",
      member: true,
    },
    { shared: shared("Reviewer"), member: false },
  ],
};

type Config = Record<string, unknown>;
/** A type that runs `echo` agents and keeps what a brought-over one carries. */
const type = (efforts: readonly string[] = ["low", "high"]) =>
  ({
    key: "test/echo",
    title: "Echo",
    importShared: (source: { runtime?: string; model: string }) =>
      source.runtime === "echo" ? { model: source.model } : undefined,
    exportShared: (config: Config) => ({
      runtime: "echo",
      model: String(config.model),
    }),
    carry: (config: Config) => ({
      instructions: config.instructions as string,
      workspace: config.workspace as string,
      sessionScope: config.scope as "thread" | "channel",
    }),
    models: () => ({
      current: "big",
      models: [
        {
          id: "big",
          label: "Big",
          efforts: efforts.map((id) => ({ id, label: id })),
        },
      ],
    }),
  }) as unknown as RegisteredAgentType;

/** Agents that are made as their type's `adopt` would make them. */
function fakeAgents(saveTeam = async (team: unknown) => team as Team) {
  const port = vi.fn(async (input: Record<string, unknown>) => ({
    agent: {
      pubkey: `key-${input.name}`,
      name: input.name,
      type: input.type,
      config: {
        ...(input.config as Config),
        instructions: input.instructions,
        workspace: input.workspace,
        scope: input.sessionScope,
      },
    } as unknown as Agent,
    notes: [],
  }));
  return {
    port,
    saveTeam: vi.fn(saveTeam),
    snapshot: () => ({ teams: [] as Team[] }),
  } as unknown as Pick<Agents, "port" | "saveTeam" | "snapshot"> & {
    port: typeof port;
    saveTeam: ReturnType<typeof vi.fn>;
  };
}
const blob = (value: unknown) =>
  new Blob([typeof value === "string" ? value : JSON.stringify(value)]);
const written = () => JSON.parse(teamSnapshotJson(file));

it("reads back the team file it writes", async () => {
  expect(await readTeamSnapshot(blob(teamSnapshotJson(file)))).toEqual(file);
  expect(written()).toMatchObject({
    format: "buzz-team-snapshot",
    version: 1,
    team: { name: "Research", workspace: "research-team" },
    agents: [{ effort: "high", sessionScope: "channel", member: true }, {}],
  });
});

it.each([
  [
    "a path as workspace",
    { team: { workspace: "../elsewhere" } },
    /folder name/,
  ],
  [
    "an absolute workspace",
    { team: { workspace: "/srv/team" } },
    /folder name/,
  ],
  ["a team without a name", { team: { name: " " } }, /no name/],
  ["an unknown version", { version: 2 }, /version/],
])("refuses %s", async (_label, change, refusal) => {
  const base = written();
  const changed = {
    ...base,
    ...change,
    team: { ...base.team, ...(change as { team?: object }).team },
  };
  await expect(readTeamSnapshot(blob(changed))).rejects.toThrow(refusal);
});

it("refuses agent files, bad agent settings and credentials", async () => {
  const base = written();
  const withAgent = (change: object) => ({
    ...base,
    agents: [{ ...base.agents[0], ...change }, base.agents[1]],
  });
  await expect(
    readTeamSnapshot(blob({ format: "buzz-agent-snapshot", version: 1 })),
  ).rejects.toThrow(/Import an agent/);
  await expect(
    readTeamSnapshot(blob(withAgent({ effort: "High!" }))),
  ).rejects.toThrow(/thinking level/);
  await expect(
    readTeamSnapshot(blob(withAgent({ sessionScope: "everywhere" }))),
  ).rejects.toThrow(/session scope/);
  await expect(
    readTeamSnapshot(
      blob({ ...base, agents: [base.agents[0], base.agents[0]] }),
    ),
  ).rejects.toThrow(/Two agents are named "Lead"/);
  await expect(
    readTeamSnapshot(
      blob({
        ...base,
        team: { ...base.team, instructions: "password: hunter2hunter2" },
      }),
    ),
  ).rejects.toThrow(/credential/);
  await expect(
    readTeamSnapshot(blob({ ...base, agents: [{ ...base.agents[1] }] })),
  ).rejects.toThrow(/no members/);
});

it("imports every agent with its settings, then the team of its members", async () => {
  const agents = fakeAgents();
  const result = await importTeam(agents, file, [type()]);
  expect(agents.port.mock.calls.map(([input]) => input)).toEqual([
    {
      source: "shared",
      type: "test/echo",
      name: "Lead",
      instructions: "You are Lead.",
      config: { model: "big", effort: "high" },
      workspace: "~/research-team",
      sessionScope: "channel",
    },
    {
      source: "shared",
      type: "test/echo",
      name: "Reviewer",
      instructions: "You are Reviewer.",
      config: { model: "big" },
      workspace: "~/research-team",
    },
  ]);
  // The reviewer works beside the team: it is made, but is no member.
  expect(agents.saveTeam).toHaveBeenCalledWith({
    draft: expect.any(String),
    name: "Research",
    instructions: "Work together.",
    members: ["key-Lead"],
  });
  expect(result.created.map((agent) => agent.name)).toEqual([
    "Lead",
    "Reviewer",
  ]);
  expect(result.team).toBeDefined();
  expect(result.problem).toBeUndefined();
  expect(result.notes).toEqual([]);
});

it("makes nothing when this computer cannot run one of the agents", async () => {
  const agents = fakeAgents();
  const other = {
    ...file,
    agents: [
      ...file.agents.slice(0, 1),
      { shared: shared("Reviewer", "other"), member: false },
    ],
  };
  await expect(importTeam(agents, other, [type()])).rejects.toThrow(
    /Nothing was imported: no harness on this computer runs "Reviewer" \(other\)/,
  );
  expect(agents.port).not.toHaveBeenCalled();
  expect(agents.saveTeam).not.toHaveBeenCalled();
});

it("says so when a model lacks the thinking level", async () => {
  const result = await importTeam(fakeAgents(), file, [type(["low"])]);
  expect(result.team).toBeDefined();
  expect(result.notes).toEqual([
    'Lead: its model has no "high" thinking level and will use its own default.',
  ]);
});

it("stays quiet when the model list cannot answer yet", async () => {
  const cold = { ...type(), models: () => ({ current: "", models: [] }) };
  const result = await importTeam(fakeAgents(), file, [
    cold as unknown as RegisteredAgentType,
  ]);
  expect(result.team).toBeDefined();
  expect(result.notes).toEqual([]);
});

it("keeps the agents and reports when the team cannot be saved", async () => {
  const agents = fakeAgents(async () => {
    throw new Error("the relay refused it");
  });
  const result = await importTeam(agents, file, [type()]);
  expect(result.created).toHaveLength(2);
  expect(result.team).toBeUndefined();
  // Not a refusal that passes with time, so it is not tried again.
  expect(agents.saveTeam).toHaveBeenCalledTimes(1);
  expect(result.problem).toBe(
    "The agents were created, but the team was not saved: the relay refused it",
  );
});

it("waits as the relay asks and continues a rate-limited team save", async () => {
  const limited = new Error(
    "rate-limited: quota exceeded; retry in 22s Added Lead. Reopen the team to continue.",
  );
  let calls = 0;
  const agents = fakeAgents(async (team) => {
    if (calls++ === 0) throw limited;
    return team as Team;
  });
  // The first save left a synced team behind, which the next one revises.
  const partial = { id: "", name: "Research", revision: "r1" } as Team;
  const saved: Team[] = [];
  agents.snapshot = (() => ({ teams: saved })) as never;
  const waits: number[] = [];
  const result = await importTeam(agents, file, [type()], async (ms) => {
    waits.push(ms);
    const first = agents.saveTeam.mock.calls[0]?.[0] as { draft: string };
    saved.push({ ...partial, id: first.draft });
  });
  expect(waits).toEqual([23_000]);
  expect(result.team).toBeDefined();
  expect(result.problem).toBeUndefined();
  const [first, second] = agents.saveTeam.mock.calls.map(([team]) => team);
  expect(second).toMatchObject({
    id: first.draft,
    opened: { revision: "r1" },
    members: ["key-Lead"],
  });
  expect(second).not.toHaveProperty("draft");
});

it("waits out both forms of a relay pause before the team is saved", async () => {
  const refusals = [
    "rate-limited: quota exceeded; retry in 22s",
    "Relay requests paused; retry in 6s",
    "Can't tell yet whether Lead is in relay.example; try again shortly",
  ];
  const agents = fakeAgents(async (team) => {
    const refusal = refusals.shift();
    if (refusal) throw new Error(refusal);
    return team as Team;
  });
  const waits: number[] = [];
  const result = await importTeam(agents, file, [type()], async (ms) => {
    waits.push(ms);
  });
  expect(waits).toEqual([23_000, 7_000, 6_000]);
  expect(result.team).toBeDefined();
  expect(result.problem).toBeUndefined();
});

it("gives up on a rate limit after a few tries and reports it", async () => {
  const agents = fakeAgents(async () => {
    throw new Error("rate-limited: quota exceeded; retry in 500s");
  });
  const waits: number[] = [];
  const result = await importTeam(agents, file, [type()], async (ms) => {
    waits.push(ms);
  });
  expect(waits).toEqual(Array(5).fill(61_000));
  expect(agents.saveTeam).toHaveBeenCalledTimes(6);
  expect(result.problem).toMatch(/team was not saved: rate-limited/);
});

it("stops at an agent that cannot be created and saves no team", async () => {
  const agents = fakeAgents();
  const make = agents.port.getMockImplementation();
  agents.port.mockImplementation(async (input) => {
    if (input.name === "Reviewer") throw new Error("relay refused");
    if (!make) throw new Error("no implementation");
    return make(input);
  });
  const result = await importTeam(agents, file, [type()]);
  expect(result.created.map((agent) => agent.name)).toEqual(["Lead"]);
  expect(result.problem).toMatch(
    /"Reviewer" could not be created.*relay refused/,
  );
  expect(agents.saveTeam).not.toHaveBeenCalled();
});

it("exports a team's members with their settings and shared folder", () => {
  const member = (name: string, workspace: string): Agent =>
    ({
      pubkey: `key-${name}`,
      name,
      type: "test/echo",
      config: {
        model: "big",
        effort: name === "Lead" ? "high" : "",
        instructions: `You are ${name}.`,
        workspace,
        scope: "channel",
      },
    }) as unknown as Agent;
  const team: Team = {
    id: "t",
    name: "Research",
    instructions: "Work together.",
    members: ["key-Lead", "key-Scout"],
  };
  const exported = teamFile(
    team,
    [member("Lead", "~/research-team"), member("Scout", "~/research-team")],
    [type()],
  );
  expect(exported).toMatchObject({
    name: "Research",
    workspace: "research-team",
    agents: [
      { shared: shared("Lead"), effort: "high", sessionScope: "channel" },
      { shared: shared("Scout"), sessionScope: "channel", member: true },
    ],
  });
  expect(exported.agents[1]).not.toHaveProperty("effort");
  // Different folders, or one that is a path: no folder travels.
  expect(
    teamFile(
      team,
      [member("Lead", "~/research-team"), member("Scout", "/srv/work")],
      [type()],
    ),
  ).not.toHaveProperty("workspace");
  expect(() =>
    teamFile(team, [member("Lead", "~/research-team")], [type()]),
  ).toThrow(/not on this device/);
});
