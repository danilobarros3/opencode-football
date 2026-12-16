# Open Code Football

> **Built entirely with [OpenCode](https://opencode.ai)**, the open source AI coding agent.
> Every line of code, the gameplay, the synthesized music and crowd, the security hardening and the
> TypeScript migration were created by chatting with OpenCode, one request at a time.

A retro 16-bit style American football game for **macOS, Windows and the web**, with a TV-broadcast camera
behind the offense, a painted pixel-art intro and title screen, and an original Mega Drive–style FM soundtrack.
Written in **TypeScript** (strictest settings, zero runtime dependencies) on HTML5 Canvas and packaged with Electron.

## Made with OpenCode

This project is a showcase of what you can build with [OpenCode](https://opencode.ai) from an empty folder:

- **Game logic:** rules, downs, clock, kicks, play calling and CPU AI for offense and defense.
- **Graphics:** perspective stadium and field, outlined players drawn at any size, HUD and menus, all drawn in code.
- **Audio:** sound effects, a 16-bar FM title theme and a stadium crowd made of synthesized voices, all generated with
  WebAudio, with no audio files.
- **Engineering:** a full migration from JavaScript to strict TypeScript, a hardened Electron shell, a tiny secure
  web server and packaging for macOS and Windows, each tested by OpenCode with automated screenshots.

The workflow was simple: describe what you want ("make it easier to score", "add a crowd sound", "the intro
should look like this GIF"), let OpenCode change the code, then run `npm start` and give feedback.

## Play and edit online

- **Play:** https://danilobarros3.github.io/opencode-football/
- **Playground:** https://danilobarros3.github.io/opencode-football/playground/ — the game's real TypeScript
  code in an editor next to the running game. Change anything (team colors in `sprites.ts`, speeds and difficulty in
  `game/rules.ts`...), press **Run** and see it instantly. Everything compiles and runs in your browser: no account,
  no server, and your edits stay on your machine.

## Edit it with OpenCode in your browser

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/danilobarros3/opencode-football?quickstart=1)

Click the button (a free GitHub account is enough) to get your own copy of the project in the cloud, with the
**OpenCode web interface** ready to use and the web version of the game running. Nothing you change affects this
repository or anyone else, and it runs on GitHub's machines, not on yours.

1. Wait for the setup to finish (2–3 minutes the first time). OpenCode opens in a new browser tab (port 4096).
   If it doesn't, open the **Ports** tab and click the globe icon next to port 4096.
2. On the OpenCode screen, click **Use password** and paste the password shown in the terminal.
3. Open the **Open Code Football** session and ask for what you want with one of OpenCode's free models, for
   example *"make the RIVALS team green and black"* or *"run the game"*.
4. The game is on port 8080 and rebuilds on every change: reload its tab to see the result.

You can also edit the files by hand in the editor; the game rebuilds the same way.

## Credits

- **Original idea:** Fabio Barros came up with the concept of a retro, 16-bit style American football game.
- **Development:** Danilo Barros, building the whole game with [OpenCode](https://opencode.ai).

## Game flow

1. **Intro** – a painted field-goal animation (`src/assets/intro/f01–f09.png`): #22 runs up, kicks, the ball sails
   through the uprights and the team celebrates. Any key skips it.
2. **Press Start** – the title artwork (`src/assets/title.jpg`) with the original title theme looping.
3. **Choose your team** – OPEN CODE (OC, red and gold) vs RIVALS (RIV, white and blue).
4. **Match** – four 2:00 quarters. You receive the opening kickoff; the CPU receives in the second half.

## Running

```bash
npm install        # first time only
npm start          # compiles the TypeScript and opens the game (fullscreen)
npm run typecheck  # type-checks everything without emitting files
```

Source code lives in `src/ts/` (game) and `electron/` (window). `npm run build` compiles to `src/js/` and
`build/electron/`, which are generated and not committed. The game loads as ES modules through a custom
`app://game/` protocol, so opening `index.html` directly with a double-click does not work.

### Web version

```bash
npm run web          # builds and serves at http://127.0.0.1:8080
PORT=9000 npm run web
```

The server (`scripts/serve.mts`, no dependencies) only accepts local connections, serves only the game files in
`src/` (blocks `../` and source maps) and sends the same strict CSP as the app. To publish online, run
`npm run build` and upload `src/` (without `src/ts/` and the `.map` files) to any static host.

## Building the executables

The `dist` commands compile the TypeScript before packaging.

| Command | Output (`dist/`) |
| --- | --- |
| `npm run dist:mac` | universal `.dmg` (Apple Silicon + Intel) |
| `npm run dist:win` | `.zip` with `Open Code Football.exe` (Windows x64) |
| `npm run dist` | both |
| `npm run dist:win-installer` | NSIS installer + portable `.exe` |

`dist:win-installer` uses `makensis`, an Intel binary: on Apple Silicon it needs Rosetta
(`softwareupdate --install-rosetta`), or run it on a Windows machine.
The Mac app gets an *ad-hoc* signature (`mac.identity: "-"`). This is required because the Electron Fuses modify the
binary, and on Apple Silicon a binary with a broken signature is killed at launch. It is not an Apple Developer ID
signature, so on macOS open the app the first time with **right-click → Open**. On Windows, use
**More info → Run anyway** in SmartScreen.

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Move | Arrows / WASD | Stick / D-pad |
| Snap / Sprint / Confirm | Space | A |
| Pass to receiver 1 / 2 / 3 / 4 | 1 2 3 4 | X / Y / B / LT-RT |
| Call a play | 1 2 3 4 or ← → + Space | |
| Switch defender | Shift / Q | LB / RB |
| Shed a block (defense) | Mash Space | A |
| Pause | Esc / P | Start / Select |
| Fullscreen (the app starts fullscreen) | F / F11 / Alt+Enter toggle window ↔ fullscreen | |
| Mute | M | |

**Offense:** choose HB DIVE, QUICK SLANT, DEEP SHOT or KICK. KICK becomes a field goal within 58 yards of the
goal posts and a punt otherwise. On pass plays the 4 receivers (3 wide receivers + the tight end) show their key
number above their heads. Passing is free: whoever has the ball on your offense (QB, a receiver after a catch, the HB
on a run) can pass again to 1/2/3/4 as many times as you like, anywhere on the field. An incompletion or an
interception ends the play.

**Defense:** choose RUN STOP, COVER 2 or BLITZ. You control the player with the yellow ring.

**Kicks (field goal, punt and kickoff):** after the snap the kick meter appears.
1. **Space** locks the **power**, which keeps going up and down. On a field goal, the white tick marks the minimum
   power needed to reach the posts.
2. **Space** locks the **aim**, which swings side to side. On a field goal, the green zone is between the uprights.
   On punts and kickoffs, the red ends send the ball out of bounds.
3. The kicker runs up and kicks.

**Kickoff:** the game starts with a kickoff, and every touchdown, field goal or safety is followed by one. The second
half starts with one too.
- **Receiving:** you control the returner. If you don't move, he runs to where the ball will land. If the ball
  bounces, go get it; it's dead if nobody picks it up within 3 seconds.
- **Kicking:** after the kick you control a coverage player (Shift/Q switches) and must tackle the returner.
- A ball into the end zone is a touchback (ball on the 25). A kickoff out of bounds gives the opponent the ball on the 40.

## Project structure

```
electron/main.mts          Electron window + app:// protocol + security lockdown
src/index.html, style.css  game page (strict CSP)
src/assets/                title artwork and intro animation frames
src/ts/main.ts             boot, fixed 60 Hz loop, pixel-perfect scaling
src/ts/util.ts             math, seeded RNG, canvas helpers, checks (invariant, at)
src/ts/font.ts             5x7 bitmap font + logo text
src/ts/audio.ts            synthesized effects, music and crowd (WebAudio)
src/ts/input.ts            keyboard + gamepad
src/ts/sprites.ts          teams, ball, crowd texture, pixel primitives
src/ts/players.ts          big outlined players, drawn at any size
src/ts/scenes/             intro, title, team select, scene manager
src/ts/game/types.ts       data model (player, ball, kick, play, game state)
src/ts/game/rules.ts       dimensions, difficulty (EASE), speeds and playbook
src/ts/game/state.ts       match state and helpers
src/ts/game/football.ts    rules, AI, passing, kicks, results, clock
src/ts/render/view.ts      perspective camera, stadium, field and players
src/ts/render/match.ts     match rendering and scoreboard
src/ts/render/overlays.ts  play-call menu, kick meter, messages, pause
scripts/serve.mts          local web server for the browser version
```

Your offense's difficulty lives in `EASE` in `src/ts/game/rules.ts` (CPU defender speed, coverage lag, block
duration, tackle reach, broken-tackle and interception chances). The same file holds the speeds (`ROLE_SPEED`), quarter
length (`QUARTER_SECONDS`), tackle radius and the playbook (`OFF_CALLS`, `DEF_ASSIGN`).

## Security

- **Strictest TypeScript:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noPropertyAccessFromIndexSignature` and `noUnused*`. No `any` and no `@ts-ignore`. Ball, kick and play-result
  states are discriminated unions with exhaustive checks.
- **Isolated renderer:** `sandbox`, `contextIsolation`, no Node.js and no preload. Files are served over
  `app://game/` only from inside `src/`, with path-traversal protection and an allowlist of file types.
- **Strict CSP** (`default-src 'none'`), no inline scripts or styles. All network access is blocked.
- **Window lockdown:** navigation, new windows, `<webview>` and permission requests are denied (only fullscreen is
  allowed). Single instance only, and DevTools are disabled in the packaged app.
- **Electron Fuses** at package time: no `RunAsNode`, no `NODE_OPTIONS`, no `--inspect`, ASAR-only loading with
  integrity validation, encrypted cookies and no extra privileges for `file://`.
- **Dependencies:** zero runtime dependencies. Dev dependencies are TypeScript, `@types/node`, Electron and
  electron-builder, with TypeScript and `@types/node` pinned to exact versions.
