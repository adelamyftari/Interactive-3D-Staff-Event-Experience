import { exportBackup, importState } from "@/lib/server/state";
import { readJson, respond } from "@/lib/server/http";

/** Downloads everything: lists, winners and settings, as a JSON file to keep or move. */
export function GET(request: Request) {
  return respond(request, false, async () => {
    const backup = await exportBackup();
    const stamp = backup.exportedAt.slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
    return new Response(JSON.stringify(backup, null, 1), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="lucky-staff-backup-${stamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  });
}

/** Imports a backup or the previous version's saved state. `apply: false` only previews it. */
export function POST(request: Request) {
  return respond(request, true, async () => {
    const { payload, apply } = await readJson(request);
    return importState(payload, apply === true);
  });
}
