import { readState } from "@/lib/server/state";
import { respond } from "@/lib/server/http";

/** The guest lists, winners and settings, for this computer only. */
export function GET(request: Request) {
  return respond(request, false, readState);
}
