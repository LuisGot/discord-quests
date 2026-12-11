# discord-quests

Completes accepted Discord quests from the terminal, without the desktop client or a game.

## Use

```sh
discord-quests
```

On first run, it asks for your Discord token: press Enter to open Discord in your browser, then copy the token from the developer tools as shown. The token is stored in `~/.config/discord-quests/token`; when it stops working, you are asked again. Accept quests in Discord first, then run the command and claim the rewards in Discord afterwards. Ctrl+C stops the current quest.

Video, game, and activity quests are supported; quests that need an achievement inside an activity are not. Discord treats automated completion as a terms violation and can suspend quest access.

## Development

Install the command from the source:

```sh
bun install
bun link
```

`bun run typecheck` checks types. `bun run build` compiles a standalone executable to `dist/discord-quests`.
