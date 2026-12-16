import { setRemoveWinner } from "@/lib/server/state";
import { readJson, respond } from "@/lib/server/http";

export function POST(request: Request) {
  return respond(request, true, async () => {
    const { removeWinner } = await readJson(request);
    return { state: await setRemoveWinner(removeWinner) };
  });
}
