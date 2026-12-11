const ESC = "\x1b[";
const FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";

const style = (code: string) => (text: string) =>
  `${ESC}${code}m${text}${ESC}0m`;
export const dim = style("2");
export const green = style("32");
export const red = style("31");
export const accent = style("38;5;105");

let active: { stop(lines?: string[]): void } | undefined;
process.on("exit", () => active?.stop());

/** Redraws the lines of `view` in place, with an animated spinner frame, until stopped. */
export function live(view: (spinner: string) => string[]) {
  let height = 0;
  let frame = 0;
  const draw = (lines: string[]) => {
    process.stdout.write(
      `\r${height > 1 ? `${ESC}${height - 1}A` : ""}${ESC}J${lines.join("\n")}`,
    );
    height = lines.length;
  };
  const tick = () => draw(view(accent(FRAMES.charAt(frame++ % FRAMES.length))));
  const timer = setInterval(tick, 80);
  process.stdout.write(`${ESC}?25l`);
  tick();

  const handle = {
    stop(lines: string[] = []) {
      clearInterval(timer);
      draw(lines);
      process.stdout.write(`${lines.length ? "\n" : ""}${ESC}?25h`);
      active = undefined;
    },
  };
  return (active = handle);
}

export async function spin<T>(label: string, task: Promise<T>) {
  const view = live((spinner) => [`${spinner} ${label}`]);
  try {
    return await task;
  } finally {
    view.stop();
  }
}

/** Reads a line without showing it. An empty line calls `onEmpty` and keeps reading. */
export function secret(label: string, onEmpty: () => void) {
  const { stdin, stdout } = process;
  stdout.write(label);
  stdin.setRawMode?.(true);
  stdin.resume();
  let input = "";
  return new Promise<string>((resolve) => {
    // Ctrl+C, Ctrl+D, or the end of piped input.
    const cancel = () => {
      stdin.setRawMode?.(false);
      stdout.write("\n");
      process.exit(130);
    };
    const read = (chunk: Buffer) => {
      for (const char of chunk.toString()) {
        if (char === "\x03" || char === "\x04") {
          cancel();
        } else if (char === "\x7f") {
          input = input.slice(0, -1);
        } else if (char !== "\r" && char !== "\n") {
          input += char;
        } else if (input.trim()) {
          stdin.off("data", read).off("end", cancel);
          stdin.setRawMode?.(false);
          stdin.pause();
          stdout.write("\n");
          return resolve(input.trim());
        } else {
          onEmpty();
        }
      }
    };
    stdin.on("data", read).on("end", cancel);
  });
}

export function bar(seconds: number, total: number, width = 24) {
  const filled = Math.round((width * seconds) / total);
  return accent("━".repeat(filled)) + dim("─".repeat(width - filled));
}

export function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
