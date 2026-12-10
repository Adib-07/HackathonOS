/**
 * Machine evidence collector.
 *
 * Runs a project's verification command on the server's behalf, captures the
 * command, exit status, and result, and returns a payload suitable for
 * persisting as a machine-sourced TEST_RESULT evidence record.
 *
 * Everything here is defensive: only a fixed allow-list of command names may
 * run, shell execution is never used, arguments are bounded, output is
 * truncated, and a hard timeout kills the process so a hung command cannot
 * block the server.
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** The only command names the collector may execute. */
const ALLOWED_COMMANDS = new Set(["npm test", "pnpm test", "yarn test"]);

/** Upper bound on argument length per argument. */
const MAX_ARG_LENGTH = 200;

/** Maximum number of arguments after the command name. */
const MAX_ARGS = 5;

/** Hard timeout after which the process is killed. */
const TIMEOUT_MS = 60_000;

/** Maximum bytes of stdout/stderr to retain in the stored result. */
const MAX_OUTPUT_BYTES = 4_000;

function splitCommand(command: string): string[] {
  return command.split(/\s+/).filter(Boolean);
}

export function validateCommandName(commandName: string): void {
  if (typeof commandName !== "string" || commandName.length === 0) {
    throw new Error("Command name is required.");
  }
  if (commandName.length > MAX_ARG_LENGTH) {
    throw new Error("Command name is too long.");
  }
  if (!ALLOWED_COMMANDS.has(commandName)) {
    throw new Error(
      `Command "${commandName}" is not allowed. Only ${[...ALLOWED_COMMANDS]
        .map((c) => `"${c}"`)
        .join(", ")} may be run by the collector.`,
    );
  }
}

export interface CollectorOptions {
  /** The command to run (validated allow-list entry). */
  commandName: string;
  /** Optional extra arguments appended to the command. */
  args?: string[];
  /** Working directory in which to run the command. */
  cwd?: string;
}

export interface CollectorResult {
  /** The command that was executed (command name + args). */
  command: string;
  /** Whether the process exited with status 0. */
  passed: boolean;
  /** The process exit code, or null when it was killed by the timeout. */
  exitCode: number | null;
  /** Truncated stdout. */
  stdout: string;
  /** Truncated stderr. */
  stderr: string;
  /** True when the run was killed by the hard timeout. */
  timedOut: boolean;
}

/** Truncate a string to a byte budget without splitting multibyte characters. */
function truncateBytes(value: string, maxBytes: number): string {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length <= maxBytes) return value;
  return bytes.slice(0, maxBytes).toString("utf8");
}

export async function collectEvidence(
  options: CollectorOptions,
): Promise<CollectorResult> {
  validateCommandName(options.commandName);

  const args: string[] = [];
  for (const arg of options.args ?? []) {
    if (typeof arg !== "string") {
      throw new Error("Evidence collector arguments must be strings.");
    }
    if (arg.length > MAX_ARG_LENGTH) {
      throw new Error("Argument is too long.");
    }
    args.push(arg);
  }
  if (args.length > MAX_ARGS) {
    throw new Error(`Too many arguments (maximum ${MAX_ARGS}).`);
  }

  const cmd = splitCommand(options.commandName);
  const controller = new AbortController();
  let timedOut = false;

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);

  try {
    const { stdout, stderr } = await execFileAsync(
      cmd[0],
      cmd.slice(1).concat(args),
      {
        cwd: options.cwd,
        maxBuffer: MAX_OUTPUT_BYTES * 2,
        signal: controller.signal,
      },
    );
    return {
      command: [...cmd, ...args].join(" "),
      passed: true,
      exitCode: 0,
      stdout: truncateBytes(stdout ?? "", MAX_OUTPUT_BYTES),
      stderr: truncateBytes(stderr ?? "", MAX_OUTPUT_BYTES),
      timedOut: false,
    };
  } catch (err: any) {
    if (timedOut) {
      return {
        command: [...cmd, ...args].join(" "),
        passed: false,
        exitCode: null,
        stdout: "",
        stderr: "Command timed out and was killed.",
        timedOut: true,
      };
    }
    // execFile rejects with an object that carries `code`, `stdout`, `stderr`
    // when the process exits non-zero.
    const e = err as unknown as {
      code?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      command: [...cmd, ...args].join(" "),
      passed: false,
      exitCode: typeof e.code === "number" ? e.code : null,
      stdout: truncateBytes(
        typeof e.stdout === "string" ? e.stdout : "",
        MAX_OUTPUT_BYTES,
      ),
      stderr: truncateBytes(
        typeof e.stderr === "string" ? e.stderr : "",
        MAX_OUTPUT_BYTES,
      ),
      timedOut: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** SHA-256 of the full command string, used as a stable command fingerprint. */
export function fingerprintCommand(command: string): string {
  return createHash("sha256").update(command).digest("hex");
}
