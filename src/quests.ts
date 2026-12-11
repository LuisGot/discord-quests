import { setTimeout as sleep } from "node:timers/promises";
import type { Api } from "./api";

const TASKS = [
  "WATCH_VIDEO",
  "PLAY_ON_DESKTOP",
  "PLAY_ACTIVITY",
  "WATCH_VIDEO_ON_MOBILE",
] as const;

export interface Quest {
  id: string;
  name: string;
  task: (typeof TASKS)[number];
  target: number;
  progress: number;
  appId?: string;
}

interface Status {
  enrolled_at?: string | null;
  completed_at?: string | null;
  progress?: Record<string, { value: number } | undefined>;
}

interface QuestData {
  id: string;
  config: {
    expires_at: string;
    messages: { quest_name: string };
    application?: { id: string };
    task_config_v2: {
      tasks: Record<
        string,
        { target: number; applications?: { id: string }[] } | undefined
      >;
    };
  };
  user_status: Status | null;
}

/** Accepted quests that are neither completed nor expired. */
export async function openQuests(api: Api) {
  const data = await api.get<{
    quests: QuestData[];
    quest_access_suspended_until: string | null;
  }>("/quests/@me");
  const quests = data.quests.flatMap(
    ({ id, config, user_status: status }): Quest[] => {
      const task = TASKS.find((task) => config.task_config_v2.tasks[task]);
      const open =
        status?.enrolled_at &&
        !status.completed_at &&
        Date.parse(config.expires_at) > Date.now();
      if (!task || !open) return [];
      const { target, applications } = config.task_config_v2.tasks[task]!;
      const appId = config.application?.id ?? applications?.[0]?.id;
      return [
        {
          id,
          name: config.messages.quest_name,
          task,
          target,
          progress: status.progress?.[task]?.value ?? 0,
          appId,
        },
      ];
    },
  );
  return { quests, suspendedUntil: data.quest_access_suspended_until };
}

interface Run {
  api: Api;
  quest: Quest;
  /** Called with the progress in seconds whenever Discord confirms it. */
  report(seconds: number): void;
  /** Aborting stops the quest the way closing the game would. */
  signal: AbortSignal;
}

export async function complete(run: Run) {
  switch (run.quest.task) {
    case "WATCH_VIDEO":
    case "WATCH_VIDEO_ON_MOBILE":
      return watch(run);
    case "PLAY_ON_DESKTOP":
      return heartbeat(run, await game(run.api, run.quest.appId), 60);
    case "PLAY_ACTIVITY": {
      const call = { stream_key: `call:${await recentDm(run.api)}:1` };
      return heartbeat(run, call, 20, call);
    }
  }
}

/** Reports the playback position in real time, as the video player does. */
async function watch({ api, quest, report, signal }: Run) {
  let seconds = quest.progress;
  while (seconds < quest.target) {
    await sleep(Math.min(7, quest.target - seconds) * 1000, undefined, {
      signal,
    });
    seconds = Math.min(quest.target, seconds + 7);
    const status = await api.post<Status>(
      `/quests/${quest.id}/video-progress`,
      {
        timestamp: Math.min(quest.target, seconds + Math.random()),
      },
    );
    report(seconds);
    if (status.completed_at) return;
  }
  await api.post(`/quests/${quest.id}/video-progress`, {
    timestamp: quest.target,
  });
}

/** Beats like the client while it sees the game running; the last beat is timed to the target. */
async function heartbeat(
  { api, quest, report, signal }: Run,
  body: object,
  interval: number,
  end: object = {},
) {
  let completed = false;
  try {
    while (true) {
      const status = await api.post<Status>(`/quests/${quest.id}/heartbeat`, {
        ...body,
        terminal: false,
      });
      const seconds = status.progress?.[quest.task]?.value ?? 0;
      report(seconds);
      completed = status.completed_at != null;
      if (completed || seconds >= quest.target) return;
      const left = quest.target - seconds;
      await sleep((left > interval ? interval : left + 1) * 1000, undefined, {
        signal,
      });
    }
  } finally {
    if (!completed)
      await api
        .post(`/quests/${quest.id}/heartbeat`, { ...end, terminal: true })
        .catch(() => {});
  }
}

/** The game as the client reports a detected one: its application and the last two parts of its executable path. */
async function game(api: Api, appId?: string) {
  if (!appId) throw new Error("Quest names no game");
  const [app] = await api
    .get<{ name: string; executables?: { os: string; name: string }[] }[]>(
      `/applications/public?application_ids=${appId}`,
    )
    .catch(() => []);
  if (!app) return { application_id: appId };
  const exe = app.executables
    ?.find((executable) => executable.os === "win32")
    ?.name.replace(">", "");
  const path =
    `${app.name}/${exe ?? app.name.replace(/[\\/:*?"<>|]/g, "")}`.toLowerCase();
  return {
    application_id: appId,
    executable_path: path.split("/").slice(-2).join("/"),
  };
}

/** Activities run in a call; the most recent DM serves as one. */
async function recentDm(api: Api) {
  const channels = await api.get<
    { id: string; last_message_id: string | null }[]
  >("/users/@me/channels");
  const latest = (channel: { last_message_id: string | null }) =>
    BigInt(channel.last_message_id ?? 0);
  const dm = channels.reduce<(typeof channels)[number] | undefined>(
    (a, b) => (!a || latest(b) > latest(a) ? b : a),
    undefined,
  );
  if (!dm) throw new Error("Activity quests need at least one DM");
  return dm.id;
}
