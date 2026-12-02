// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type {
  Agent,
  Agents,
  RegisteredAgentType,
} from "../../features/agents/service";
import { teamSnapshotJson } from "../../features/agents/team-share";
import { ToastProvider } from "../../shared/design-system/ui/Toast";
import { TeamFileImport } from "./TeamFile";

afterEach(cleanup);

const echo = {
  key: "test/echo",
  title: "Echo",
  importShared: (source: { runtime?: string; model: string }) =>
    source.runtime === "echo" ? { model: source.model } : undefined,
  carry: (config: Record<string, string>) => ({ workspace: config.workspace }),
} as unknown as RegisteredAgentType;
const teamJson = (runtime: string) =>
  teamSnapshotJson({
    name: "Research",
    instructions: "Work together.",
    workspace: "research-team",
    agents: [
      {
        shared: { name: "Lead", model: "big", runtime, instructions: "Lead." },
        member: true,
      },
    ],
  });

async function choose(json: string) {
  const port = vi.fn(async (input: Record<string, unknown>) => ({
    agent: {
      pubkey: "key-lead",
      name: input.name,
      type: input.type,
      config: { workspace: input.workspace },
    } as unknown as Agent,
    notes: [],
  }));
  const saveTeam = vi.fn(async (team: unknown) => team);
  const onImported = vi.fn();
  const user = userEvent.setup();
  render(
    <TeamFileImport
      agents={
        { port, saveTeam, snapshot: () => ({ teams: [] }) } as unknown as Agents
      }
      types={[echo]}
      onImported={onImported}
    />,
    { wrapper: ToastProvider },
  );
  await user.upload(
    screen.getByLabelText("Choose team file"),
    new File([json], "research.team.json", { type: "application/json" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Import Research" });
  return { user, dialog, port, saveTeam, onImported };
}

it("shows what a team file holds, then imports it", async () => {
  const { user, dialog, port, saveTeam, onImported } = await choose(
    teamJson("echo"),
  );
  expect(dialog).toHaveTextContent(
    "1 new agent and their team, working in ~/research-team.",
  );
  expect(within(dialog).getByText("Lead")).toBeInTheDocument();
  expect(within(dialog).getByText("Echo · big")).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Import" }));
  await vi.waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
  expect(port).toHaveBeenCalledTimes(1);
  expect(saveTeam).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Research", members: ["key-lead"] }),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("refuses a team this computer cannot run, before making anything", async () => {
  const { dialog, port } = await choose(teamJson("other"));
  expect(within(dialog).getByRole("alert")).toHaveTextContent(
    'Nothing was imported: no harness on this computer runs "Lead" (other).',
  );
  expect(within(dialog).getByRole("button", { name: "Import" })).toBeDisabled();
  expect(port).not.toHaveBeenCalled();
});

it("says why a file is not a team file", async () => {
  const user = userEvent.setup();
  render(
    <TeamFileImport
      agents={{} as unknown as Agents}
      types={[echo]}
      onImported={vi.fn()}
    />,
    { wrapper: ToastProvider },
  );
  await user.upload(
    screen.getByLabelText("Choose team file"),
    new File(['{"format":"buzz-agent-snapshot","version":1}'], "a.json", {
      type: "application/json",
    }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Failed to read team file. This file holds one agent. Use Import an agent.",
  );
});
