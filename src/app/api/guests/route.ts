import { addGuest, removeGuest, resetList, UserError } from "@/lib/server/state";
import { readJson, respond } from "@/lib/server/http";

/** Adds or removes a guest on one date, or puts the date back to its Excel list. */
export function POST(request: Request) {
  return respond(request, true, async () => {
    const body = await readJson(request);
    switch (body.action) {
      case "add":
        return { state: await addGuest(body.date, body.guest, body.index) };
      case "remove":
        return removeGuest(body.date, body.name);
      case "reset":
        return { state: await resetList(body.date) };
      default:
        throw new UserError("Unknown action.");
    }
  });
}
