import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { api, DiscordError } from "./api";
import { dim, red, secret, spin } from "./ui";

const tokenFile = join(
  process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
  "discord-quests",
  "token",
);

const STEPS = [
  "Log in with your Discord token:",
  dim("  1. Press Enter to open Discord in your browser and log in"),
  dim("  2. Open the developer tools → Network and reload the page"),
  dim(
    '  3. Filter for "api", select a request and copy its Authorization header',
  ),
];

/** Signs in with the saved token, or asks for a new one until Discord accepts it. */
export async function signIn() {
  const saved = (await readFile(tokenFile, "utf8").catch(() => "")).trim();
  if (saved) {
    const login = await check(saved);
    if (login) return login;
    console.log(red("Your saved token no longer works."));
  }
  console.log(STEPS.join("\n"));
  while (true) {
    const token = await secret("Token: ", openDiscord);
    const login = await check(token);
    if (login) {
      await mkdir(dirname(tokenFile), { recursive: true, mode: 0o700 });
      await writeFile(tokenFile, token, { mode: 0o600 });
      return login;
    }
    console.log(red("Discord didn't accept that token."));
  }
}

async function check(token: string) {
  const discord = api(token);
  const user = await spin(
    "Signing in",
    discord.get<{ username: string }>("/users/@me"),
  ).catch((error) => {
    if (error instanceof DiscordError && error.status === 401) return undefined;
    throw error;
  });
  return user && { discord, username: user.username };
}

function openDiscord() {
  const { platform } = process;
  const opener =
    platform === "darwin"
      ? "open"
      : platform === "win32"
        ? "explorer"
        : "xdg-open";
  Bun.spawn([opener, "https://discord.com/app"], {
    stdio: ["ignore", "ignore", "ignore"],
  });
}
