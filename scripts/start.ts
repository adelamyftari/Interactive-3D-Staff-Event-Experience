/**
 * Starts the production server where it runs:
 * - on Railway: on every interface (0.0.0.0) and the port Railway assigns in PORT;
 * - on this computer: on this computer only (127.0.0.1), port 3000, as before.
 * HOST and PORT override both.
 *
 * Usage: npm start (after npm run build)
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const onRailway = Boolean(process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT);
const host = process.env.HOST || (onRailway ? "0.0.0.0" : "127.0.0.1");
const port = process.env.PORT || "3000";

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const server = spawn(process.execPath, [next, "start", "-H", host, "-p", port], { stdio: "inherit", env: process.env });

/* Railway stops a deployment with SIGTERM: pass it on so the server shuts down cleanly. */
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => server.kill(signal));
server.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
