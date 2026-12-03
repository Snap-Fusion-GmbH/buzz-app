// The real bootloops.sh, driven through BootLoopsToolkit, installing from a
// throwaway toolkit repository into a throwaway home.
import { execFile, spawn as spawnChild } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";
import type { Spawn } from "../claude-code/claude";
import { localStore } from "../../features/agents/store";
import { BootLoopsToolkit } from "./toolkit";

const exec = promisify(execFile);
const homes: string[] = [];
afterEach(async () => {
  await Promise.all(
    homes.splice(0).map((home) => rm(home, { recursive: true, force: true })),
  );
});

/** A toolkit repository whose gate self-tests pass, or fail with `broken`. */
async function repository(home: string, broken = false) {
  const repo = join(home, "repo");
  const files: Record<string, string> = {
    "tools/baller/baller/dps_lint.py": "import sys\nsys.exit(0)\n",
    "tools/emitall/battery.py": `import sys\nsys.exit(${broken ? 1 : 0})\n`,
    "tools/emitall/run.py": "import sys\nsys.exit(0)\n",
    "tools/README.md": "# tools\n",
    "tools/emitall/GUIDE.md": "# emitall guide\n",
    "tools/BATTERIES.json": JSON.stringify({
      emitall: { cmd: "python3 battery.py", cwd: "package" },
    }),
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(repo, name)), { recursive: true });
    await writeFile(join(repo, name), text);
  }
  const git = (...args: string[]) => exec("git", args, { cwd: repo });
  await git("init", "--quiet");
  await git("add", ".");
  await git(
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "commit",
    "--quiet",
    "-m",
    "toolkit",
  );
  return {
    repo,
    revision: (await git("rev-parse", "HEAD")).stdout.trim(),
  };
}

/** The host's `bootloops-sh` grant (`bash -c`) as a child process in `home`. */
const spawnIn =
  (home: string, source: string): Spawn =>
  async (_id, options) => {
    const child = spawnChild("bash", ["-c", ...(options?.args ?? [])], {
      env: {
        ...process.env,
        HOME: home,
        XDG_DATA_HOME: join(home, "data"),
        BUZZ_BOOTLOOPS_SOURCE: source,
        ...(options?.env as Record<string, string> | undefined),
      },
    });
    child.stdout.on("data", (data) => options?.onStdout?.(String(data)));
    child.stderr.on("data", (data) => options?.onStderr?.(String(data)));
    const exited = new Promise<number | null>((resolve) =>
      child.on("close", (code) => resolve(code)),
    );
    return {
      exited,
      kill: async () => void child.kill(),
    } as unknown as Awaited<ReturnType<Spawn>>;
  };

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
  };
}

async function setUp(broken = false) {
  const home = await mkdtemp(join(tmpdir(), "buzz-bootloops-"));
  homes.push(home);
  const { repo, revision } = await repository(home, broken);
  const toolkit = new BootLoopsToolkit(
    spawnIn(home, repo),
    localStore(memory()),
    revision,
  );
  return { home, repo, revision, toolkit };
}

it("installs, checks and uses the pinned revision before a turn", async () => {
  const { home, revision, toolkit } = await setUp();
  await toolkit.installed(new AbortController().signal);
  expect(toolkit.snapshot()).toEqual({
    status: "ready",
    path: join(home, "data/buzz/bootloops", revision),
  });
  const battery = await toolkit.run("battery", ["emitall"]);
  expect(battery.stdout.trim()).toBe(
    `cd ${join(home, "data/buzz/bootloops", revision, "tools/emitall")} && python3 battery.py`,
  );
});

it("keeps a failed install out of use", async () => {
  const { home, revision, toolkit } = await setUp(true);
  await expect(toolkit.installed(new AbortController().signal)).rejects.toThrow(
    "The BootLoops toolkit is not installed",
  );
  expect(toolkit.snapshot().status).toBe("failed");
  expect((await toolkit.run("path")).code).toBe(127);
  // Downloaded but never switched to: the next attempt checks it again.
  expect(await readdir(join(home, "data/buzz/bootloops"))).toContain(revision);
});

it("refuses names that would leave the toolkit's folders", async () => {
  const { toolkit } = await setUp();
  await toolkit.installed(new AbortController().signal);
  expect((await toolkit.run("guide", ["../repo"])).code).toBe(2);
  expect((await toolkit.run("install", ["../../etc"])).code).toBe(2);
  expect((await toolkit.run("guide", ["emitall"])).stdout).toBe(
    "# emitall guide\n",
  );
});
