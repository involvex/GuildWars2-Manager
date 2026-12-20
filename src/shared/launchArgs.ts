import type { AccountProfile, LaunchMode } from "./types";

/**
 * Builds the Guild Wars 2 launch argument list for an account profile.
 * Never embeds credentials on argv.
 */
export function buildLaunchArgs(
  account: AccountProfile,
  mode: LaunchMode,
): string[] {
  const args: string[] = [];

  if (mode === "shareArchive") {
    args.push("-shareArchive");
  }

  switch (account.provider) {
    case "arenanet":
      break;
    case "steam":
      args.push("-provider", "Steam");
      break;
    case "epic":
      args.push("-provider", "Epic");
      break;
    default: {
      const exhaustive: never = account.provider;
      throw new Error(`Unhandled account provider: ${String(exhaustive)}`);
    }
  }

  for (let i = 0; i < account.launchArgs.length; i += 1) {
    const trimmed = account.launchArgs[i]?.trim() ?? "";
    if (!trimmed) continue;
    // Avoid duplicating managed flags or embedding credentials.
    const lower = trimmed.toLowerCase();
    if (lower === "-sharearchive") continue;
    if (lower === "-email" || lower === "-password") {
      // Also skip the following credential value token if present.
      const next = account.launchArgs[i + 1]?.trim() ?? "";
      if (next && !next.startsWith("-")) {
        i += 1;
      }
      continue;
    }
    args.push(trimmed);
  }

  return args;
}

export const COMMON_LAUNCH_FLAGS: Array<{
  flag: string;
  label: string;
  description: string;
}> = [
  {
    flag: "-maploadinfo",
    label: "Map Load Info",
    description: "Shows load progress and map info on loading screens.",
  },
  {
    flag: "-nopatchui",
    label: "Skip Patcher UI",
    description: "Skips the launcher window when already patched.",
  },
  {
    flag: "-autologin",
    label: "Auto Login",
    description: "Clicks Play/Log In automatically using saved Local.dat.",
  },
  {
    flag: "-windowed",
    label: "Windowed Mode",
    description: "Starts the game client in windowed mode.",
  },
  {
    flag: "-fps 60",
    label: "Cap 60 FPS",
    description: "Limits client framerate to 60 FPS (helpful for alts).",
  },
  {
    flag: "-nomusic",
    label: "No Music",
    description: "Disables background music on launch.",
  },
];

export function splitFlagTokens(rawArgs: string[]): string[] {
  const out: string[] = [];
  for (const entry of rawArgs) {
    const parts = entry.trim().split(/\s+/).filter(Boolean);
    out.push(...parts);
  }
  return out;
}
