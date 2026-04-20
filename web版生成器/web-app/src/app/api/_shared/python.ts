import path from "node:path";
import { existsSync } from "node:fs";

export type PythonCommand = {
  bin: string;
  prefixArgs?: string[];
};

const BUNDLED_PYTHON_CANDIDATES = [
  process.env.PYTHON_BIN ?? "",
  process.env.CODEX_PYTHON_BIN ?? "",
  path.join(
    process.env.USERPROFILE ?? "C:\\Users\\A",
    ".cache",
    "codex-runtimes",
    "codex-primary-runtime",
    "dependencies",
    "python",
    "python.exe"
  ),
  "python",
  "py"
];

export function getPythonCommands(): PythonCommand[] {
  const explicitCandidates = BUNDLED_PYTHON_CANDIDATES.slice(0, 3)
    .map((item) => item.trim())
    .filter(Boolean);
  const fallbackCandidates = BUNDLED_PYTHON_CANDIDATES.slice(3)
    .map((item) => item.trim())
    .filter(Boolean);

  const commands: PythonCommand[] = [];
  const seen = new Set<string>();

  const addCommands = (candidates: string[], allowBareCommand: boolean) => {
    for (const candidate of candidates) {
      const normalized = candidate.toLowerCase();
      if (seen.has(normalized)) continue;

      const isLauncher = normalized === "py";
      const isBareCommand = normalized === "python" || isLauncher;
      if (isBareCommand && !allowBareCommand) continue;
      if (!isBareCommand && !existsSync(candidate)) continue;

      seen.add(normalized);
      commands.push({
        bin: candidate,
        prefixArgs: isLauncher ? ["-3"] : []
      });
    }
  };

  addCommands(explicitCandidates, false);
  if (commands.length > 0) return commands;

  addCommands(fallbackCandidates, true);
  return commands;
}
