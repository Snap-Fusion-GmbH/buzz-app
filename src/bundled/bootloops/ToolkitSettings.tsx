import { useEffect, useSyncExternalStore } from "react";
import { Button } from "../../shared/design-system/ui/Button";
import { PreferenceRow } from "../../shared/design-system/ui/PreferenceRow";
import { SettingsGroup } from "../../shared/design-system/ui/SettingsGroup";
import { SwitchPreferenceRow } from "../../shared/design-system/ui/SwitchPreferenceRow";
import type { BootLoopsToolkit } from "./toolkit";

const STATUS = {
  unknown: "Checking…",
  missing: "Not installed. It installs with the first BootLoops agent's turn.",
  installing: "Installing and checking…",
  ready: "Installed and checked.",
  failed: "The last install failed.",
} as const;

export function ToolkitSettings({ toolkit }: { toolkit: BootLoopsToolkit }) {
  const state = useSyncExternalStore(toolkit.subscribe, toolkit.snapshot);
  const gates = useSyncExternalStore(toolkit.subscribe, toolkit.gates);
  useEffect(() => {
    if (toolkit.snapshot().status === "unknown") void toolkit.refresh();
  }, [toolkit]);
  const busy = state.status === "installing";
  return (
    <SettingsGroup>
      <PreferenceRow
        title="Toolkit"
        subtitle={`${STATUS[state.status]} Revision ${toolkit.revision.slice(0, 12)}.${state.path ? ` ${state.path}` : ""}`}
        feedback={state.status === "failed" ? state.error : undefined}
        trailing={
          <Button disabled={busy} onClick={() => void toolkit.install()}>
            {state.status === "ready" ? "Reinstall" : "Install"}
          </Button>
        }
      />
      <SwitchPreferenceRow
        label="Refuse gated tool calls"
        description="Off, BootLoops agents are told what a gate found. On, a long engine run outside Turnstile or a bare msolve call is refused, and Python edits with precision hazards must be fixed."
        checked={gates === "block"}
        onCheckedChange={(checked) =>
          void toolkit.setGates(checked ? "block" : "warn")
        }
      />
    </SettingsGroup>
  );
}
