import { useMemo, useRef, useState } from "react";
import { useAgents } from "../../features/agents/react";
import type {
  Agent,
  Agents,
  RegisteredAgentType,
  Team,
} from "../../features/agents/service";
import {
  importTeam,
  planTeamImport,
  readTeamSnapshot,
  teamFile,
  teamSnapshotJson,
  type TeamFile,
  type TeamImport,
} from "../../features/agents/team-share";
import { Button } from "../../shared/design-system/ui/Button";
import { Dialog } from "../../shared/design-system/ui/Dialog";
import { InlineHeader } from "../../shared/design-system/ui/Header";
import { PreferenceRow } from "../../shared/design-system/ui/PreferenceRow";
import { SettingsGroup } from "../../shared/design-system/ui/SettingsGroup";
import { useToastNotification } from "../../shared/design-system/ui/Toast";
import { fileName, saveFile } from "./AgentShareDialog";

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Saves the team and its members' settings as a `.team.json`. */
export function TeamExportButton({
  agents,
  team,
  saved,
  disabled,
}: {
  agents: Agents;
  team: Team;
  saved: readonly Agent[];
  disabled: boolean;
}) {
  const { types } = useAgents(agents);
  const notify = useToastNotification();
  const [pending, setPending] = useState(false);
  const run = async () => {
    setPending(true);
    try {
      const json = teamSnapshotJson(teamFile(team, saved, types));
      const path = await saveFile(
        new Blob([json], { type: "application/json" }),
        fileName(team.name, "json", "team"),
      );
      notify(`Saved ${team.name}${path ? ` to ${path}` : ""}.`, "success");
    } catch (reason) {
      notify(`Couldn’t export ${team.name}. ${message(reason)}`, "error");
    } finally {
      setPending(false);
    }
  };
  return (
    <Button
      disabled={disabled}
      loading={pending}
      title="Save this team and its members' settings as a file"
      onClick={() => void run()}
    >
      Export
    </Button>
  );
}

/** A `.team.json`, imported as new agents and their team. */
export function TeamFileImport({
  agents,
  types,
  onImported,
}: {
  agents: Agents;
  types: readonly RegisteredAgentType[];
  onImported(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [file, setFile] = useState<TeamFile>();
  const [error, setError] = useState("");
  const read = async (chosen: File) => {
    setError("");
    try {
      setFile(await readTeamSnapshot(chosen));
    } catch (reason) {
      setError(`Failed to read team file. ${message(reason)}`);
    }
  };
  return (
    <section
      aria-label="Import team file"
      className="flex flex-col items-start gap-2"
    >
      <InlineHeader
        title="Import team file"
        subtitle="Its agents are created new, each with a fresh keypair and the settings the file states, then the team."
      />
      <Button
        ref={trigger}
        size="compact"
        variant="outline"
        onClick={() => input.current?.click()}
      >
        Choose file
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json"
        aria-label="Choose team file"
        hidden
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          event.target.value = "";
          if (chosen) void read(chosen);
        }}
      />
      {error && (
        <p role="alert" className="m-0 text-body-sm text-danger">
          {error}
        </p>
      )}
      {file && (
        <TeamImportDialog
          file={file}
          agents={agents}
          types={types}
          finalFocus={trigger}
          onClose={(imported) => {
            setFile(undefined);
            if (imported) onImported();
          }}
        />
      )}
    </section>
  );
}

function TeamImportDialog({
  file,
  agents,
  types,
  finalFocus,
  onClose,
}: {
  file: TeamFile;
  agents: Agents;
  types: readonly RegisteredAgentType[];
  finalFocus: React.RefObject<HTMLButtonElement | null>;
  /** Whether anything was made. */
  onClose(imported: boolean): void;
}) {
  // What each agent imports as, or why this computer cannot import the team.
  const plan = useMemo(() => {
    try {
      return { rows: planTeamImport(file, types) };
    } catch (reason) {
      return { refused: message(reason) };
    }
  }, [file, types]);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<TeamImport>();
  const [error, setError] = useState("");
  const run = async () => {
    setPending(true);
    setError("");
    try {
      const done = await importTeam(agents, file, types);
      // Nothing to read: the team is there as the file states it.
      if (done.team && !done.notes.length) onClose(true);
      else setResult(done);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setPending(false);
    }
  };
  const close = () => onClose(!!result?.created.length);
  return (
    <Dialog
      open
      title={`Import ${file.name}`}
      description={
        result
          ? result.team
            ? "Imported, with differences from the file."
            : "Not fully imported."
          : `${file.agents.length} new agent${file.agents.length === 1 ? "" : "s"} and their team${file.workspace ? `, working in ~/${file.workspace}` : ""}.`
      }
      finalFocus={finalFocus}
      preventClose={pending}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      actions={
        result ? (
          <Button variant="primary" onClick={close}>
            Done
          </Button>
        ) : (
          <>
            <Button disabled={pending} onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!plan.rows}
              loading={pending}
              onClick={() => void run()}
            >
              Import
            </Button>
          </>
        )
      }
    >
      <div className="grid gap-4">
        {result ? (
          <>
            {result.problem && (
              <p role="alert" className="m-0 text-body-sm text-danger">
                {result.problem}
              </p>
            )}
            {result.created.length > 0 && (
              <p className="m-0 text-body-sm">
                Created: {result.created.map((agent) => agent.name).join(", ")}.
              </p>
            )}
            {result.notes.length > 0 && (
              <ul className="m-0 grid gap-1 pl-4 text-body-sm">
                {result.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <>
            <SettingsGroup>
              {file.agents.map(
                ({ shared, effort, sessionScope, member }, i) => (
                  <PreferenceRow
                    key={shared.name}
                    title={shared.name}
                    subtitle={[
                      plan.rows?.[i]?.type.title ?? shared.runtime,
                      shared.model,
                      effort && `${effort} thinking`,
                      sessionScope && `one session per ${sessionScope}`,
                      !member && "works beside the team",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                ),
              )}
            </SettingsGroup>
            {pending && (
              <p role="status" className="m-0 text-body-sm text-secondary">
                Creating the agents and their team. This can take a minute or
                two while the relay paces requests.
              </p>
            )}
            {(plan.refused || error) && (
              <p role="alert" className="m-0 text-body-sm text-danger">
                {plan.refused || error}
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
