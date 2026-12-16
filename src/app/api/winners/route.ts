import { clearWinners, UserError } from "@/lib/server/state";
import { readJson, respond } from "@/lib/server/http";

/** Clears the winner history of one date. A copy of the state is kept in the backups folder first. */
export function POST(request: Request) {
  return respond(request, true, async () => {
    const { action, date } = await readJson(request);
    if (action !== "clear") throw new UserError("Unknown action.");
    return { state: await clearWinners(date) };
  });
}
