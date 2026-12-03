// Buzz's copy of the BootLoops toolkit: installs the pinned revision through
// `bootloops.sh`, runs its steps for the gates and tools, and keeps the gate
// mode this device chose.
import type { AgentStore } from "../../features/agents/store";
import type { Spawn } from "../claude-code/claude";
import script from "./bootloops.sh?raw";

/** The toolkit revision this build installs: a commit of
 * github.com/BootLoops-ai/bootloops. */
export const TOOLKIT_REVISION = "95dfb7251f00d05a1c5a5184bde1a2ce5ebad270";
/** `warn` reports findings to the agent; `block` refuses the tool call. */
export type GateMode = "warn" | "block";
const GATES_KEY = "buzz.bootloops.gates.v1";
const INSTALL_TIMEOUT_MS = 15 * 60_000;
const STEP_TIMEOUT_MS = 60_000;
const OUTPUT_LIMIT = 60_000;

export type StepResult = Readonly<{
  code: number;
  stdout: string;
  stderr: string;
}>;
export type ToolkitState = Readonly<{
  status: "unknown" | "missing" | "installing" | "ready" | "failed";
  path?: string;
  error?: string;
}>;

export class BootLoopsToolkit {
  private state: ToolkitState = { status: "unknown" };
  private readonly listeners = new Set<() => void>();
  private installing: Promise<void> | undefined;

  constructor(
    private readonly spawn: Spawn | undefined,
    private readonly storage: AgentStore,
    readonly revision = TOOLKIT_REVISION,
  ) {}

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(state: ToolkitState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  gates = (): GateMode =>
    this.storage.get(GATES_KEY) === "block" ? "block" : "warn";
  setGates = async (mode: GateMode) => {
    await this.storage.set(GATES_KEY, mode);
    for (const listener of this.listeners) listener();
  };

  async run(
    step: string,
    args: readonly string[] = [],
    options: Readonly<{
      timeoutMs?: number;
      env?: Readonly<Record<string, string>>;
    }> = {},
  ): Promise<StepResult> {
    if (!this.spawn) throw new Error("BootLoops needs the desktop app");
    let stdout = "";
    let stderr = "";
    const process = await this.spawn("bootloops-sh", {
      args: [script, "bootloops.sh", step, ...args],
      ...(options.env ? { env: options.env } : {}),
      onStdout: (data) => {
        stdout = (stdout + data).slice(-OUTPUT_LIMIT);
      },
      onStderr: (data) => {
        stderr = (stderr + data).slice(-OUTPUT_LIMIT);
      },
    });
    const timer = setTimeout(
      () => void process.kill(),
      options.timeoutMs ?? STEP_TIMEOUT_MS,
    );
    // A killed step, such as one past its deadline, has no exit code.
    const code = (await process.exited) ?? -1;
    clearTimeout(timer);
    return { code, stdout, stderr };
  }

  async refresh() {
    const { code, stdout, stderr } = await this.run("path");
    const path = stdout.trim();
    if (code === 0 && path.endsWith(`/${this.revision}`))
      this.set({ status: "ready", path });
    else if (code === 0 || code === 127) this.set({ status: "missing" });
    else this.set({ status: "failed", error: stderr.trim() });
  }

  /** Installs the pinned revision, checks it, then puts it in use. A failure
   * leaves the copy in use, if any, as it was. */
  install() {
    this.installing ??= (async () => {
      this.set({ status: "installing" });
      try {
        const steps: [string, string[], Record<string, string>?][] = [
          ["install", [this.revision]],
          ["check", [], { BUZZ_BOOTLOOPS_REVISION: this.revision }],
          ["use", [this.revision]],
        ];
        for (const [step, args, env] of steps) {
          const result = await this.run(step, args, {
            timeoutMs: INSTALL_TIMEOUT_MS,
            ...(env ? { env } : {}),
          });
          if (result.code !== 0)
            throw new Error(
              result.stderr.trim() ||
                result.stdout.trim() ||
                `BootLoops ${step} failed`,
            );
        }
        await this.refresh();
      } catch (error) {
        this.set({
          status: "failed",
          error: error instanceof Error ? error.message : String(error),
        });
      } finally {
        this.installing = undefined;
      }
    })();
    return this.installing;
  }

  /** Waits for the pinned revision to be in use, installing it first when it
   * is not; rejects when `signal` aborts or the install failed. */
  async installed(signal: AbortSignal) {
    if (this.state.status !== "ready") await this.refresh();
    if (this.state.status !== "ready") {
      const done = this.install();
      await new Promise<void>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        void done.then(() => {
          signal.removeEventListener("abort", abort);
          resolve();
        });
        if (signal.aborted) abort();
      });
    }
    const { status, error } = this.state;
    if (status !== "ready")
      throw new Error(
        `The BootLoops toolkit is not installed${error ? `: ${error}` : ""}`,
      );
  }
}
