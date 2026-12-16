import { draw } from "@/lib/server/state";
import { readJson, respond } from "@/lib/server/http";

/** Draws the winner before the reel moves. The page then lands the reel on this person. */
export function POST(request: Request) {
  return respond(request, true, async () => {
    const { date, requestId } = await readJson(request);
    return draw(date, requestId);
  });
}
