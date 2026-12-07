# VEIL UI

Vite, TypeScript, Three.js and WebXR. The Pi serves the built UI along with
`/ws`, `/health` and `/cam/whep` on the same origin.

## Develop locally

Install Node.js 24 and run the following in `UI/`.

```bash
npm ci
npm run mock   # first terminal, simulated robot
npm run dev    # second terminal, open http://localhost:5173
```

For a real Pi, the [Pi installation guide](../Robot/RaspberryPi/README.md) is the
main setup path. To proxy Vite to a Pi instead, set
`VEIL_ROBOT_HOST=<pi-host>:8080` before starting Vite.

## Build and test

```bash
npm run build
npm test
npx playwright install chromium
node tests/e2e/smoke.mjs
```

Set `CHROME_PATH` to a local Chromium executable if using a system browser.
Build output is in `UI/dist/`. Browser tests use a loopback mock and send no
commands to physical hardware.
