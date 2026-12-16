import { parseWorkbook } from "@/lib/server/parse-workbook";
import { replaceWorkbook, restoreDataWorkbook, UserError } from "@/lib/server/state";
import { readJson, respond } from "@/lib/server/http";

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Uploading a workbook replaces the guest lists; winners are kept. The file is read here,
 * on this computer, and only its guest lists are kept. "use-data-folder" goes back to the
 * workbook in the data folder.
 */
export function POST(request: Request) {
  return respond(request, true, async () => {
    if (request.headers.get("content-type")?.includes("application/json")) {
      const { action } = await readJson(request);
      if (action !== "use-data-folder") throw new UserError("Unknown action.");
      return { state: await restoreDataWorkbook() };
    }
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new UserError("Choose an Excel workbook (.xlsx).");
    if (file.size > MAX_BYTES) throw new UserError("This workbook is too large.");
    if (!/\.xlsx$/i.test(file.name)) throw new UserError("Choose an Excel workbook (.xlsx).");
    const { lists, duplicates } = await parseWorkbook(await file.arrayBuffer());
    return { state: await replaceWorkbook(file.name, lists), duplicatesRemoved: duplicates.length };
  });
}
