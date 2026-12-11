import { release } from "node:os";

const BASE = "https://discord.com/api/v9";
const CLIENT = {
  version: "0.0.427",
  chrome: "152.0.7977.169",
  electron: "44.11.4",
};

export class DiscordError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type Api = ReturnType<typeof api>;

export function api(token?: string) {
  async function call<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<T> {
    const headers: Record<string, string> = { ...(await desktopIdentity()) };
    if (token) headers.Authorization = token;
    if (body !== undefined) headers["Content-Type"] = "application/json";

    for (let attempt = 1; ; attempt++) {
      const response = await fetch(BASE + path, {
        method,
        headers,
        body: JSON.stringify(body),
      }).catch(() => {
        if (attempt === 5) throw new DiscordError(0, "Discord is unreachable");
      });
      if (!response) {
        await Bun.sleep(attempt * 2000);
        continue;
      }
      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        retry_after?: number;
      };
      if (response.status === 429) {
        await Bun.sleep((data.retry_after ?? 5) * 1000);
        continue;
      }
      if (!response.ok) {
        throw new DiscordError(
          response.status,
          data.message ?? response.statusText,
        );
      }
      return data as T;
    }
  }

  return {
    get: <T>(path: string) => call<T>("GET", path),
    post: <T>(path: string, body: unknown) => call<T>("POST", path, body),
  };
}

let identity: Promise<Record<string, string>> | undefined;

/** Discord only counts game quests from the desktop client, so every request identifies as the macOS app. */
function desktopIdentity() {
  return (identity ??= (async () => {
    const agent = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) discord/${CLIENT.version} Chrome/${CLIENT.chrome} Electron/${CLIENT.electron} Safari/537.36`;
    const page = await fetch("https://discord.com/app", {
      headers: { "User-Agent": agent },
    })
      .then((response) => response.text())
      .catch(() => "");
    const build = page.match(/"BUILD_NUMBER":"(\d+)"/)?.[1];
    const properties = {
      os: "Mac OS X",
      browser: "Discord Client",
      release_channel: "stable",
      client_version: CLIENT.version,
      os_version: release(),
      os_arch: process.arch,
      app_arch: process.arch,
      system_locale: Intl.DateTimeFormat().resolvedOptions().locale,
      has_client_mods: false,
      browser_user_agent: agent,
      browser_version: CLIENT.electron,
      client_build_number: build ? Number(build) : null,
      native_build_number: null,
      client_event_source: null,
    };
    return {
      "User-Agent": agent,
      "X-Super-Properties": Buffer.from(JSON.stringify(properties)).toString(
        "base64",
      ),
    };
  })());
}
