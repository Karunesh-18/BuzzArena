# BuzzArena
Private, local-network quiz buzzer for a host PC and any number of phone players (up to 100). No online account, database service, paid API, or internet needed while playing.

## Quick start on Windows
1. Install **Node.js 24 LTS** (minimum 22.13) and extract the entire ZIP.
2. Open the BuzzArena folder and double-click **start.bat**. First run installs dependencies from npm, which needs internet. Allow Node through Windows Defender Firewall on **Private networks only** if prompted.
3. Open **http://localhost:3000/host** on the PC. Keep the terminal running.
4. Connect everyone to the same Wi-Fi. Players scan the host dashboard QR or manually enter the displayed IP URL, then join with their names.

## Linux
Extract ZIP, open a terminal in BuzzArena and run:
```bash
chmod +x start.sh
./start.sh
```
Or on either platform use:
```bash
npm ci
npm run build
npm start
```
The bundled sound is served locally. The startup scripts use installed packages on subsequent launches and rebuild locally. No internet is required after dependency installation.

## Playing
- New games and rounds open automatically. The optional random opening delay is 1–3.5 seconds. **Lock buzzers** stops new buzzes. If nobody buzzed, the host can reopen the same round; once anyone buzzes, use **Next round** to start over.
- The first player answers verbally. Subsequent players can submit one private written answer, even after the host locks the buzzer, until the round is reset.
- Players see buzzer order and server timing gaps, not private answers or scores. The host sees all buzzes and answers. Close arrivals within 0.030 seconds are flagged as a reminder to review them.
- Click **Next round** without scoring to continue immediately. Previous round answers are retained in SQLite.
- In **Manual scoring**, select any round. Tap +5, -5, +2.5, -2.5, or 0 to assign (not add) that round's points, or type any decimal value (up to ±1 billion). Use **Edit quick points** to change presets on the host PC. Save all players together. Blank inputs save zero. Use Undo to reverse the last saved scoring edit, including across rounds. The host-only **Leaderboard** ranks saved totals and shares ranks for ties.
- Refreshing or reconnecting in the same browser preserves a player's session, buzz, and answer submission. A second tab using that session displaces the earlier connection. Use the same browser/profile; clearing site data removes the session token. Duplicate names are blocked.
- The host can start a new game when finished; this permanently clears the current game. A restart keeps manual locks, locks interrupted countdowns and rounds with existing buzzes, keeps untouched open rounds available and preserves rounds, players and scores.

## Sound and network
Choose Classic, Meme boom, Cartoon boing or Squeaky duck on each device. **Load audio** previews a local file up to 5 MB and plays up to three seconds per buzz. Custom clips last until reload. Tap **Enable sound** or **Test sound** on the host and player page if needed. Browsers require a user gesture to start audio; sound also depends on your device volume and silent-mode settings. Players get vibration where the browser/device supports it (not all iOS browsers do). First and subsequent buzzes use different playback speeds of the bundled original buzzer effect.
- The host must use localhost or 127.0.0.1. Remote devices cannot access the host dashboard. If multiple LAN IPs appear, select the address for your Wi-Fi adapter.
- If phones cannot connect, disable router client isolation or guest mode, ensure the PC firewall allows inbound TCP 3000 on the private network, and confirm both devices are on the same subnet. Do not forward ports to the public internet.
- If the server cannot identify the Wi-Fi adapter, set your IP manually (use ipconfig on Windows or ip addr on Linux):
  - PowerShell: `$env:LAN_IP="192.168.1.50"; npm start`
  - Bash: `LAN_IP=192.168.1.50 npm start`
- To run on another port, set `PORT` in the same fashion and use the displayed URLs.
- HTTP is intended for a trusted private LAN. Answers are filtered server-side and never sent to other player clients; HTTP is not encrypted against someone intercepting LAN traffic. Wi-Fi latency and client/device differences affect the measured arrival order. Server-receive timestamps are authoritative, not perfect physical reaction times. No consumer app can prevent every form of device automation or impersonation.

## Data & development
- Database: `data/arena.sqlite` (Node built-in SQLite, no separate native install).
- Server: Express + Socket.IO; state changes persisted synchronously in SQLite, with per-client output filtering. Player reconnect credentials are random and host authorization checks the actual loopback socket address, localhost Host and Origin.
- UI: React, Vite, Tailwind, Framer Motion; bundled Sound-generated buzzer played through Web Audio API. Scores use JavaScript floating-point numbers.
- `npm test` exercises a real Socket.IO server and multiple clients: join, duplicate-name rejection, premature/duplicate/stale buzz rejection, host authorization, private answers, private totals, scoring multiple rounds, decimal points, undo, reconnect, persistence and new game. LAN-interface tests run when the environment exposes a LAN interface.
- No leaderboard, automatic scoring, answer timer, team mode, spectator page, question management or export.


## Verification performed
- Production Vite build: PASS.
- Node integration test with a host and multiple client sockets: PASS.
- Chromium browser smoke test with a 1440px desktop host and two separate 390px mobile browser sessions: PASS (joining, buzzer order, private answer delivery, selecting and scoring an earlier round, undo, page reload).
- The test environment did not expose real network adapter addresses; LAN QR generation was tested with a configured sample IP. Physical phone-to-PC Wi-Fi, Windows firewall behavior, actual speaker playback, and hardware vibration were not tested here.

The optional `tests/browser_smoke.py` is a browser test for a **fresh disposable** server only. Start one with a separate `BUZZ_DB`, port 3034 and valid `LAN_IP` (never use it with an existing quiz). Install Python Playwright and its Chromium browser; optionally point `CHROMIUM_PATH` to an existing Chromium executable. Run `python tests/browser_smoke.py` and inspect `test-screenshots/`.
