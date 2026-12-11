#!/usr/bin/env bun
import type { Api } from "./api";
import { signIn } from "./auth";
import { complete, openQuests, type Quest } from "./quests";
import { bar, clock, dim, green, live, red, spin } from "./ui";

interface Row {
  quest: Quest;
  state: "waiting" | "running" | "done" | "failed";
  seconds: number;
  at: number;
  error?: string;
}

let running: AbortController | undefined;
process.on("SIGINT", () =>
  running && !running.signal.aborted ? running.abort() : process.exit(130),
);

try {
  const { discord, username } = await signIn();
  console.log(dim(`Logged in as ${username}`));
  const { quests, suspendedUntil } = await spin(
    "Loading quests",
    openQuests(discord),
  );
  if (suspendedUntil)
    throw new Error(
      `Discord suspended your quest access until ${new Date(suspendedUntil).toLocaleString()}.`,
    );
  if (quests.length) {
    console.log();
    await run(discord, quests);
    console.log(dim("\nClaim your rewards in Discord."));
  } else {
    console.log("Nothing to do. Accept quests in Discord first.");
  }
} catch (error) {
  if (error instanceof Error && error.name === "AbortError") {
    console.log(dim("\nStopped."));
    process.exit(130);
  }
  console.error(red(error instanceof Error ? error.message : String(error)));
  process.exit(1);
}

async function run(discord: Api, quests: Quest[]) {
  const rows: Row[] = quests.map((quest) => ({
    quest,
    state: "waiting",
    seconds: quest.progress,
    at: 0,
  }));
  const width = Math.min(
    32,
    Math.max(...quests.map((quest) => quest.name.length)),
  );
  const render = (spinner: string) =>
    rows.map((row) => line(row, width, spinner));
  const view = live(render);
  running = new AbortController();

  for (const row of rows) {
    row.state = "running";
    row.at = Date.now();
    const report = (seconds: number) => {
      row.seconds = seconds;
      row.at = Date.now();
    };
    try {
      await complete({
        api: discord,
        quest: row.quest,
        report,
        signal: running.signal,
      });
      row.state = "done";
    } catch (error) {
      if (running.signal.aborted) {
        view.stop(render(dim("■")));
        throw error;
      }
      row.state = "failed";
      row.error = error instanceof Error ? error.message : String(error);
    }
  }
  running = undefined;
  view.stop(render(""));
}

function line(
  { quest, state, seconds, at, error }: Row,
  width: number,
  spinner: string,
) {
  const name =
    quest.name.length > width
      ? `${quest.name.slice(0, width - 1)}…`
      : quest.name.padEnd(width);
  const length = `${quest.task.startsWith("WATCH") ? "watch" : "play"} ${clock(quest.target)}`;
  switch (state) {
    case "waiting":
      return dim(`  ${name}  ${length}`);
    case "running": {
      // Discord confirms progress every 7 to 60 seconds; in between it keeps counting in real time.
      const shown = Math.min(
        quest.target,
        seconds + Math.min(60, (Date.now() - at) / 1000),
      );
      return `${spinner} ${name}  ${bar(shown, quest.target)}  ${clock(shown)} ${dim(`/ ${clock(quest.target)}`)}`;
    }
    case "done":
      return `${green("✓")} ${name}  ${dim(length)}`;
    case "failed":
      return `${red("✗")} ${name}  ${dim((error ?? "").slice(0, 40))}`;
  }
}
