# Notes for coding agents

Open Code Football is a retro American football game in strict TypeScript (no `any`, no `@ts-ignore`).

- Game source: `src/ts/` (team colors and names in `sprites.ts`; speeds, difficulty and quarter length in
  `game/rules.ts`). Electron shell: `electron/main.mts`. Never edit `src/js/` or `build/`: they are generated.
- After a change, run `npm run typecheck` and fix every error.

## Running the game ("run", "play", "start the game")

- **In a GitHub Codespace** (the `CODESPACES` environment variable is `true`): there is no screen, so do not
  run `npm start`. The web version is already served on port 8080 by `npm run web:watch` and rebuilds on every
  save. If port 8080 is not answering, start `npm run web:watch` in the background. Then tell the user to open
  `https://$CODESPACE_NAME-8080.$GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN` (or the globe icon for port 8080
  in the Ports tab) and reload it to see changes.
- **On a desktop computer:** run `npm start` in the background; it compiles and opens the game fullscreen.
