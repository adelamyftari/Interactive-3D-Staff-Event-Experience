"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { clean, clockTime, guestDetail, longDate, navDate, searchKey } from "@/lib/guests";
import { selectGuests, usePresentation } from "@/store/presentation";
import type { Guest, ImportSummary, PublicState } from "@/types/guests";
import { QuietButton } from "./QuietButton";

/**
 * The organiser's panel: the guest list, the winners and the data behind them. This is the only
 * place where anyone is counted; the main screen never shows a number.
 */

type Tab = "guests" | "winners" | "data";

function useAction() {
  const setData = usePresentation((state) => state.setData);
  const showToast = usePresentation((state) => state.showToast);
  const [busy, setBusy] = useState(false);
  const run = async <T extends { state: PublicState }>(task: () => Promise<T>, done?: (result: T) => void) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await task();
      setData(result.state);
      done?.(result);
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/** A destructive action asks once more, in place, instead of opening a dialog. */
function ConfirmButton({ children, confirm, onConfirm, disabled }: { children: ReactNode; confirm: string; onConfirm: () => void; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <QuietButton
      disabled={disabled}
      className={armed ? "!text-[#e0a3ad]" : ""}
      onClick={() => {
        if (!armed) return setArmed(true);
        setArmed(false);
        onConfirm();
      }}
    >
      {armed ? confirm : children}
    </QuietButton>
  );
}

/** Asks before something that cannot be undone from the panel. Cancel has the focus; Escape cancels. */
function ConfirmDialog({ title, children, confirm, onConfirm, onCancel, busy }: { title: string; children: ReactNode; confirm: string; onConfirm: () => void; onCancel: () => void; busy?: boolean }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[rgb(10_3_5/0.62)] px-6"
      onPointerDown={(event) => event.target === event.currentTarget && onCancel()}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        /* Only the dialog closes, not the panel behind it. */
        event.stopPropagation();
        onCancel();
      }}
    >
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-[25rem] rounded-sm border border-line bg-panel p-7 shadow-[0_24px_60px_rgb(0_0_0/0.45)]">
        <h3 id="confirm-title" className="text-[17px] font-semibold text-ink">{title}</h3>
        <div className="mt-3 text-[13.5px] leading-relaxed text-ink-2">{children}</div>
        <div className="mt-7 flex justify-end gap-7 text-[13px] font-semibold">
          <QuietButton autoFocus disabled={busy} onClick={onCancel}>
            Cancel
          </QuietButton>
          <QuietButton disabled={busy} className="!text-[#e0a3ad]" onClick={onConfirm}>
            {confirm}
          </QuietButton>
        </div>
      </div>
    </div>
  );
}

const field =
  "w-full border-0 border-b border-line-strong bg-transparent px-0 py-2 text-[15px] font-medium text-ink placeholder:text-ink-3 outline-none transition-colors focus:border-ink";

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-t border-line pt-5 pb-7">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h3 className="text-[12px] font-semibold tracking-[0.05em] text-ink-3 uppercase">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function GuestPanel() {
  const open = usePresentation((state) => state.drawerOpen);
  const setOpen = usePresentation((state) => state.setDrawerOpen);
  const data = usePresentation((state) => state.data);
  const date = usePresentation((state) => state.date);
  const selectDate = usePresentation((state) => state.selectDate);
  const [tab, setTab] = useState<Tab>("guests");
  const [mounted, setMounted] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  /* Mounted as soon as it opens; unmounted only once its closing animation has run. */
  if (open && !mounted) setMounted(true);

  useGSAP(
    () => {
      if (!mounted || !root.current) return;
      if (open) {
        gsap.fromTo("[data-sheet]", { xPercent: 100 }, { xPercent: 0, duration: 0.75, ease: "power4.out" });
        gsap.fromTo("[data-veil]", { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power2.out" });
        gsap.from("[data-stagger]", { opacity: 0, y: 8, duration: 0.6, ease: "power3.out", stagger: 0.05, delay: 0.18 });
      } else {
        gsap.to("[data-sheet]", { xPercent: 100, duration: 0.5, ease: "power3.in" });
        gsap.to("[data-veil]", { opacity: 0, duration: 0.5, ease: "power2.in", onComplete: () => setMounted(false) });
      }
    },
    { scope: root, dependencies: [open, mounted] },
  );

  if (!mounted || !data) return null;

  return (
    <div ref={root} className="fixed inset-0 z-30" aria-hidden={!open}>
      <div data-veil className="absolute inset-0 bg-room/55" onClick={() => setOpen(false)} />
      <aside
        data-sheet
        role="dialog"
        aria-modal="true"
        aria-label="Guest list"
        className="absolute top-0 right-0 flex h-full w-[min(32rem,94vw)] flex-col border-l border-line bg-panel text-[14px] text-ink select-text"
      >
        <header data-stagger className="px-9 pt-9">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[26px] leading-none font-semibold tracking-[-0.025em]">Guest list</h2>
            <QuietButton className="text-[13px] font-semibold" onClick={() => setOpen(false)}>
              Close
            </QuietButton>
          </div>
          <div className="mt-7 flex gap-7">
            {data.dates.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => selectDate(value)}
                aria-current={value === date ? "date" : undefined}
                className={`text-left transition-colors duration-300 ${value === date ? "text-ink" : "text-ink-3 hover:text-ink-2"}`}
              >
                <span className="block text-[13px] font-semibold tracking-[0.02em]">{navDate(value)}</span>
                <span className="mt-1 block text-[12px] font-medium tabular-nums opacity-80">
                  {data.lists[value]?.length ?? 0} of {data.registered[value] ?? 0}
                </span>
              </button>
            ))}
          </div>
          <nav className="mt-8 flex gap-7 text-[13px] font-semibold" aria-label="Panel sections">
            {(["guests", "winners", "data"] as const).map((value) => (
              <QuietButton key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>
                {value === "guests" ? "Guests" : value === "winners" ? `Winners${date && data.winners[date]?.length ? ` (${data.winners[date].length})` : ""}` : "Data and backup"}
              </QuietButton>
            ))}
          </nav>
        </header>
        <div data-stagger className="panel-scroll mt-6 min-h-0 flex-1 overflow-y-auto px-9 pb-10">
          {date && tab === "guests" && <GuestsTab date={date} data={data} />}
          {date && tab === "winners" && <WinnersTab date={date} data={data} />}
          {tab === "data" && <DataTab date={date} data={data} />}
          {!date && tab !== "data" && <p className="text-ink-2">The workbook has no party dates.</p>}
        </div>
      </aside>
    </div>
  );
}

/* ---------------------------------------------------------------- guests */

function GuestsTab({ date, data }: { date: string; data: PublicState }) {
  const guests = usePresentation(selectGuests);
  const showToast = usePresentation((state) => state.showToast);
  const { busy, run } = useAction();
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Guest>({ name: "", department: "", casino: "" });

  const filtered = useMemo(() => {
    const key = searchKey(query);
    const sorted = [...guests].sort((a, b) => a.name.localeCompare(b.name, "en"));
    return key ? sorted.filter((guest) => searchKey(`${guest.name} ${guest.department} ${guest.casino}`).includes(key)) : sorted;
  }, [guests, query]);

  const casinos = useMemo(() => [...new Set(Object.values(data.lists).flat().map((guest) => guest.casino).filter(Boolean))].sort(), [data.lists]);
  const check = data.validation.dates.find((entry) => entry.date === date);

  const remove = (guest: Guest) =>
    run(
      () => api.removeGuest(date, guest.name),
      ({ index, guest: removed }) =>
        showToast(`${removed.name} is out of the draw for ${navDate(date)}.`, {
          label: "Undo",
          run: () => void run(() => api.addGuest(date, removed, index)),
        }),
    );

  const add = () => {
    const guest = { name: clean(draft.name), department: clean(draft.department), casino: clean(draft.casino) };
    if (!guest.name) return;
    run(
      () => api.addGuest(date, guest),
      () => {
        setDraft({ name: "", department: "", casino: "" });
        showToast(`${guest.name} is in the draw for ${navDate(date)}.`);
      },
    );
  };

  return (
    <>
      <p className="mb-6 leading-relaxed text-ink-2">
        <span className="text-ink tabular-nums">{guests.length}</span> in the draw for {longDate(date)}, of{" "}
        <span className="tabular-nums">{data.registered[date] ?? 0}</span> registered.
        {check?.expected != null && data.source.kind === "workbook" && (
          <span className={`mt-1 block ${check.actual === check.expected ? "text-ink-3" : "text-[#e0a3ad]"}`}>
            {check.actual === check.expected ? `The workbook matches the expected ${check.expected} guests.` : `The workbook lists ${check.actual} guests; ${check.expected} were expected.`}
          </span>
        )}
      </p>

      <Section
        title={adding ? "Add a guest" : "Guests in the draw"}
        aside={
          <QuietButton className="text-[13px] font-semibold" onClick={() => setAdding(!adding)}>
            {adding ? "Done" : "Add a guest"}
          </QuietButton>
        }
      >
        {adding ? (
          <form
            className="mb-8 grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            <input className={field} placeholder="Name and surname" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} autoFocus maxLength={120} />
            <input className={field} placeholder="Department" value={draft.department} onChange={(event) => setDraft({ ...draft, department: event.target.value })} maxLength={120} />
            <input className={field} placeholder="Casino" list="lucky-casinos" value={draft.casino} onChange={(event) => setDraft({ ...draft, casino: event.target.value })} maxLength={120} />
            <datalist id="lucky-casinos">
              {casinos.map((casino) => (
                <option key={casino} value={casino} />
              ))}
            </datalist>
            <div>
              <QuietButton type="submit" className="text-[13px] font-semibold !text-ink" disabled={busy || !clean(draft.name)}>
                Add to {navDate(date)}
              </QuietButton>
            </div>
          </form>
        ) : null}
        <input className={`${field} mb-4`} type="search" placeholder="Search by name, department or casino" value={query} onChange={(event) => setQuery(event.target.value)} />
        <ul>
          {filtered.map((guest) => (
            <li key={guest.name} className="group flex items-baseline justify-between gap-4 border-b border-line/60 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-semibold">{guest.name}</p>
                {guestDetail(guest) && <p className="truncate text-[12.5px] text-ink-3">{guestDetail(guest)}</p>}
              </div>
              <QuietButton
                className="shrink-0 text-[12.5px] font-semibold opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
                disabled={busy}
                onClick={() => remove(guest)}
                aria-label={`Remove ${guest.name}`}
              >
                Remove
              </QuietButton>
            </li>
          ))}
        </ul>
        {!filtered.length && <p className="py-4 text-ink-3">{query ? "Nobody matches that search." : "Nobody is left in the draw for this date."}</p>}
      </Section>
    </>
  );
}

/* ---------------------------------------------------------------- winners */

function WinnersTab({ date, data }: { date: string; data: PublicState }) {
  const showToast = usePresentation((state) => state.showToast);
  const { busy, run } = useAction();
  const winners = data.winners[date] ?? [];
  const [confirming, setConfirming] = useState(false);

  const copy = async () => {
    const lines = [`Lucky Staff Member, ${longDate(date)}`, ...winners.map((winner, index) => `${index + 1}. ${[winner.name, guestDetail(winner), clockTime(winner.at)].filter(Boolean).join(" · ")}`)];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showToast("The winners are copied.");
    } catch {
      showToast("The browser did not allow copying.");
    }
  };

  return (
    <>
      <Section
        title={`Winners · ${navDate(date)}`}
        aside={
          winners.length ? (
            <div className="flex gap-5 text-[13px] font-semibold">
              <QuietButton onClick={copy}>Copy</QuietButton>
              <QuietButton disabled={busy} onClick={() => setConfirming(true)}>
                Clear winners
              </QuietButton>
            </div>
          ) : null
        }
      >
        {winners.length ? (
          <ol>
            {winners.map((winner, index) => (
              <li key={winner.id} className="grid grid-cols-[2rem_1fr_auto] items-baseline gap-2 border-b border-line/60 py-3">
                <span className="text-[12.5px] font-semibold text-ink-3 tabular-nums">{index + 1}</span>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{winner.name}</p>
                  {guestDetail(winner) && <p className="truncate text-[12.5px] text-ink-3">{guestDetail(winner)}</p>}
                </div>
                <span className="text-[12.5px] text-ink-3 tabular-nums">{clockTime(winner.at)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-ink-3">No winners yet on this date.</p>
        )}
        <p className="mt-4 text-[12.5px] leading-relaxed text-ink-3">
          A winner leaves this date&apos;s draw at once and cannot be drawn again until the winners are cleared. Clearing puts them back in the draw; people removed by hand stay out.
        </p>
      </Section>
      {confirming && (
        <ConfirmDialog
          title={`Clear the winners for ${longDate(date)}?`}
          confirm="Clear winners"
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() =>
            run(
              () => api.clearWinners(date),
              () => {
                setConfirming(false);
                showToast(`The winners for ${navDate(date)} are cleared and back in the draw.`);
              },
            )
          }
        >
          <p>
            {winners.length} winner{winners.length === 1 ? "" : "s"} will be removed from this date&apos;s history and go back into its draw. People removed by hand stay out. Other dates are not affected.
          </p>
          <p className="mt-2 text-ink-3">A copy of the current state is saved first.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- data and backup */

function DataTab({ date, data }: { date: string | null; data: PublicState }) {
  const showToast = usePresentation((state) => state.showToast);
  const { busy, run } = useAction();
  const workbookInput = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ payload: unknown; summary: ImportSummary; fileName: string } | null>(null);
  const [checking, setChecking] = useState(false);

  const upload = (file: File | undefined) => {
    if (!file) return;
    run(
      () => api.uploadWorkbook(file),
      ({ duplicatesRemoved }) => showToast(`${file.name} is now the guest list.${duplicatesRemoved ? ` ${duplicatesRemoved} repeated name${duplicatesRemoved === 1 ? " was" : "s were"} left out.` : ""}`),
    );
  };

  const readBackup = async (file: File | undefined) => {
    if (!file) return;
    setChecking(true);
    try {
      const payload: unknown = JSON.parse(await file.text());
      const { summary } = await api.importState(payload, false);
      setPreview({ payload, summary, fileName: file.name });
    } catch (error) {
      showToast(error instanceof SyntaxError ? "That file is not a backup." : error instanceof Error ? error.message : String(error));
    } finally {
      setChecking(false);
    }
  };

  const source =
    data.source.kind === "upload"
      ? `Uploaded ${new Date(data.source.loadedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
      : data.source.kind === "none"
        ? "Upload the organisers' workbook to begin. It is kept on this server only."
        : data.hasDataWorkbook
          ? "From the data folder"
          : "Imported into the database";

  return (
    <>
      <Section title="Guest workbook">
        <p className="font-semibold break-words">{data.source.kind === "none" ? "No guest workbook yet" : data.source.fileName}</p>
        <p className="mt-1 text-[12.5px] text-ink-3">
          {source}
          {data.validation.duplicatesRemoved ? ` · ${data.validation.duplicatesRemoved} repeated name${data.validation.duplicatesRemoved === 1 ? "" : "s"} left out` : ""}
        </p>
        <div className="mt-5 flex flex-wrap gap-x-7 gap-y-3 text-[13px] font-semibold">
          <QuietButton disabled={busy} onClick={() => workbookInput.current?.click()}>
            Upload a workbook
          </QuietButton>
          {data.source.kind === "upload" && data.hasDataWorkbook && (
            <ConfirmButton disabled={busy} confirm="Click again to switch" onConfirm={() => run(() => api.restoreDataWorkbook())}>
              Use the data folder workbook
            </ConfirmButton>
          )}
          {date && (
            <ConfirmButton disabled={busy} confirm="Click again to restore" onConfirm={() => run(() => api.resetList(date), () => showToast(`The full list for ${navDate(date)} is back in the draw.`))}>
              Restore {navDate(date)} to the workbook
            </ConfirmButton>
          )}
        </div>
        <p className="mt-4 text-[12.5px] leading-relaxed text-ink-3">
          Restoring brings back everyone removed by hand on that date. Winners stay out of the draw until the winners are cleared.
        </p>
        <input ref={workbookInput} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ""; }} />
      </Section>

      <Section title="Backup">
        <div className="flex flex-wrap gap-x-7 gap-y-3 text-[13px] font-semibold">
          <a className="quiet-link" href="/api/backup" download>
            Download a backup
          </a>
          <QuietButton disabled={busy || checking} onClick={() => backupInput.current?.click()}>
            Import a backup
          </QuietButton>
        </div>
        <input ref={backupInput} type="file" accept=".json,application/json" hidden onChange={(event) => { void readBackup(event.target.files?.[0]); event.target.value = ""; }} />

        {preview && (
          <div className="mt-6 border-t border-line-strong pt-5">
            <p className="font-semibold">{preview.fileName}</p>
            <p className="mt-1 text-[12.5px] text-ink-3">
              {preview.summary.kind === "previous-version" ? "Saved from the previous version of the page." : "A backup from this app."}{" "}
              {preview.summary.sameWorkbook ? "Same guest workbook: its lists will be used." : "Different workbook: the current lists stay, without its winners."}
            </p>
            <table className="mt-4 w-full text-[12.5px] tabular-nums">
              <thead className="text-ink-3">
                <tr>
                  <th className="pb-2 text-left font-semibold">Date</th>
                  <th className="pb-2 text-right font-semibold">In the draw</th>
                  <th className="pb-2 text-right font-semibold">Winners</th>
                </tr>
              </thead>
              <tbody>
                {preview.summary.dates.map((entry) => (
                  <tr key={entry.date} className="border-t border-line/60">
                    <td className="py-2 font-semibold">{navDate(entry.date)}</td>
                    <td className="py-2 text-right">
                      {entry.eligibleBefore} → {entry.eligibleAfter}
                    </td>
                    <td className="py-2 text-right">
                      {entry.winnersBefore} → {entry.winnersAfter}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-5 flex gap-7 text-[13px] font-semibold">
              <QuietButton
                className="!text-ink"
                disabled={busy}
                onClick={() => {
                  const { payload } = preview;
                  run(
                    () => api.importState(payload, true),
                    () => {
                      setPreview(null);
                      showToast("The backup is imported. A copy of the earlier state was kept.");
                    },
                  );
                }}
              >
                Import
              </QuietButton>
              <QuietButton onClick={() => setPreview(null)}>Cancel</QuietButton>
            </div>
          </div>
        )}

        <p className="mt-6 text-[12.5px] leading-relaxed text-ink-3">
          Winners are merged, never replaced, and a copy of the current state is saved before any import. To bring over the
          previous single-page version, open <span className="text-ink-2">tools/export-previous-version.html</span> in the browser
          where that page was used, save the file it offers, and import it here.
        </p>
      </Section>
    </>
  );
}
