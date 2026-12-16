import path from "node:path";

/**
 * The private data folder: the guest list workbook, the participant rules, the saved draw state
 * and its backups. It lives outside `public/` and is git-ignored. Tests point LUCKY_DATA_DIR at invented data.
 */
/* Read at run time only: the bundler must not trace or copy this folder into the build. */
export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.LUCKY_DATA_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), "data"));
