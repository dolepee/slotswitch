import { useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { deadlineTime, readRecoverySchedule } from "./chain.ts";
import type { Clinic, RecoverySchedule, Reservation } from "./chain.ts";
import { parseSetupSheet, reviewSetup, setupSheetLimit } from "./bulkSetup.ts";
import type { SetupRow } from "./bulkSetup.ts";
import type { Wallet } from "./wallet.ts";
import "./bulkSetup.css";

type ReviewedSheet = { text: string; rows: SetupRow[] };
type ParentRoster = { clinic: Clinic; roster: Reservation[] };
type Snapshot = { data: RecoverySchedule; parent: ParentRoster };

function savedSheet(key: string): ReviewedSheet | undefined {
  try {
    const text = sessionStorage.getItem(key);
    if (text) return { text, rows: parseSetupSheet(text) };
  } catch { /* The input remains usable when storage is unavailable. */ }
}

export function BulkSetup({ clinic, roster, chainTime, realm, wallet, hasFreshRead }: {
  clinic: Clinic; roster: Reservation[]; chainTime: number; realm: string; wallet: Wallet; hasFreshRead: boolean;
}) {
  const storageKey = `slotswitch-setup-sheet:${realm}:${clinic.id}`;
  const [reviewed, setReviewed] = useState(() => savedSheet(storageKey));
  const [text, setText] = useState(reviewed?.text ?? "");
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [chunkSize, setChunkSize] = useState(12);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const address = wallet.account?.address ?? "";
  const parent = useRef({ clinic, roster });
  useLayoutEffect(() => { parent.current = { clinic, roster }; }, [clinic, roster]);
  const current = snapshot && snapshot.parent.clinic === clinic && snapshot.parent.roster === roster &&
    snapshot.data.chainTime >= chainTime ? snapshot.data : { clinic, roster, chainTime };
  const accepted = current.clinic.accepted;
  const rows = reviewed?.text === text ? reviewed.rows : undefined;
  const review = rows ? reviewSetup(rows, current.clinic, current.roster, current.chainTime, address) : [];
  const ready = review.filter(item => item.call);
  const next = ready.slice(0, chunkSize);
  const batch = next.flatMap(item => item.call ? [item.call] : []);
  const amount = batch.length;
  const scope = accepted ? "appointment" : "team enrollment";
  const template = accepted ? "alias,address,desk,start" : "alias,address";
  const controlLocked = checking || wallet.busy;

  function reviewSheet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      setReviewed({ text, rows: parseSetupSheet(text) });
      try { sessionStorage.setItem(storageKey, text); } catch { /* An in-memory review is still available. */ }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The sheet could not be read.");
    }
  }

  async function openFile(file?: File) {
    if (!file) return;
    setError("");
    if (file.size > setupSheetLimit) {
      setError("Use a roster sheet under 8 KB.");
      return;
    }
    try {
      const imported = await file.text();
      setText(previous => previous === text ? imported : previous);
    } catch {
      setError("The sheet could not be opened. Try pasting its rows.");
    }
  }

  async function signBatch() {
    if (!rows || !amount || !wallet.ready || !hasFreshRead || controlLocked) return;
    setError("");
    setChecking(true);
    try {
      const against = parent.current;
      const fresh = await readRecoverySchedule(clinic.id, realm);
      setSnapshot({ data: fresh, parent: against });
      const calls = reviewSetup(rows, fresh.clinic, fresh.roster, fresh.chainTime, address)
        .flatMap(item => item.call ? [item.call] : []).slice(0, chunkSize);
      if (parent.current !== against || fresh.chainTime < current.chainTime || fresh.clinic.accepted !== accepted ||
        JSON.stringify(calls) !== JSON.stringify(batch)) {
        setError("The confirmed roster changed. Review the updated batch before signing.");
        return;
      }
      const confirmed = await wallet.sendBatch(batch, `${amount} ${scope}${amount === 1 ? "" : "s"}`, clinic.id, realm);
      if (confirmed) {
        try {
          const after = parent.current;
          setSnapshot({ data: await readRecoverySchedule(clinic.id, realm), parent: after });
        } catch {
          setError("The batch is confirmed. The roster will update when Onyx is available.");
        }
      }
    } catch {
      setError("Onyx could not refresh this roster. Review the batch again when the network responds.");
    } finally {
      setChecking(false);
    }
  }

  return <details className="bulk-setup" open={reviewed ? true : undefined}>
    <summary>{accepted ? "Import appointments" : "Import roster"}</summary>
    <form className="form" onSubmit={reviewSheet}>
      <p className="muted">
        {accepted ? "Both desks can review the same sheet. Each desk signs only its own appointments." :
          "Review up to 12 team enrollments before signing. Desk B accepts the finished draft separately."}
      </p>
      <label>Roster sheet<textarea placeholder={template} value={text} rows={4} maxLength={setupSheetLimit}
        spellCheck={false} disabled={controlLocked} aria-describedby="bulk-sheet-format"
        onChange={event => { setText(event.target.value); setError(""); }} /></label>
      <p className="caption" id="bulk-sheet-format">Paste CSV or tab-separated rows with <code>{template}</code>.
        {accepted ? " Enter the desk as A or B and the WAT start as YYYY-MM-DD HH:MM." :
          " You can include desk and start columns now to reuse the sheet for appointments."}</p>
      <label>Choose a roster file<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
        disabled={controlLocked} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void openFile(file); }} /></label>
      <button type="submit" className="button secondary" disabled={controlLocked}>Review sheet</button>
    </form>
    {rows && <div className="bulk-review">
      <p className="caption" role="status">{review.filter(item => item.status === "confirmed").length} confirmed · {ready.length} ready
        {review.some(item => item.status === "needs review") && ` · ${review.filter(item => item.status === "needs review").length} need review`}</p>
      <ul className="bulk-rows" aria-label="Reviewed roster rows">
        {review.map(item => <li key={item.row.address}>
          <div><strong>{item.row.alias}</strong>{item.row.appointment && <span className="caption">Desk {item.row.appointment.desk} · {deadlineTime(item.row.appointment.start)}</span>}</div>
          <span className={`tag${item.status === "confirmed" ? " confirmed" : ""}`}>{next.includes(item) ? "Next batch" : item.status}</span>
          <code>{item.row.address}</code>
          {item.note && <span className="form-message">{item.note}</span>}
        </li>)}
      </ul>
      {!!amount && <p className="caption" id="bulk-sign-costs">
        {accepted ? "The issuing desk" : "Desk A"} pays the fee and storage deposit for these rows. Review the amount in Adena before approving. <a href="https://faucet.gno.land/" target="_blank" rel="noreferrer">Get test GNOT on Onyx</a>.
      </p>}
      {!!ready.length && <div className="bulk-sign button-row">
        <label>Rows per signature<select value={chunkSize} disabled={controlLocked}
          onChange={event => setChunkSize(Number(event.target.value))}>
          {[1, 4, 6, 12].map(size => <option value={size} key={size}>{size} {size === 1 ? "row" : "rows"}</option>)}
        </select></label>
        <button type="button" className="button primary" disabled={!hasFreshRead || !wallet.ready || controlLocked} aria-describedby="bulk-sign-costs"
          onClick={() => void signBatch()}>{checking ? "Checking batch…" : `Sign ${amount} ${scope}${amount === 1 ? "" : "s"}`}</button>
      </div>}
      {!!amount && <p className="caption">The next signature covers the marked rows. Confirmed rows stay out of later batches.
        {accepted && " Onyx checks for overlaps with other clinics at confirmation. One invalid row can reject the whole batch."}</p>}
    </div>}
    {error && <p className="form-message bulk-error" role="alert">{error}</p>}
  </details>;
}
