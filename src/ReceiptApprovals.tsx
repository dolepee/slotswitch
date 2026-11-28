import { useEffect, useState } from "react";
import { txLink } from "./chain.ts";
import type { Proposal, Receipt } from "./chain.ts";
import { isRecordedRecovery, recoveryApprovalHistory, recoveryProofPath } from "./recoveryApprovalHistory.ts";

export function ReceiptApprovals({ realm, proposal, receipt }: { realm: string; proposal: Proposal; receipt: Receipt }) {
  const [fixture, setFixture] = useState<unknown>();
  const recorded = isRecordedRecovery(realm, receipt.clinic, receipt.proposal);
  useEffect(() => {
    if (!recorded) return;
    const controller = new AbortController();
    fetch(recoveryProofPath(receipt.clinic), { signal: controller.signal })
      .then(response => response.ok ? response.json() : undefined)
      .then(value => {
        if (!controller.signal.aborted) setFixture(value);
      })
      .catch(() => { /* The receipt remains available when the supplemental evidence cannot load. */ });
    return () => controller.abort();
  }, [recorded, receipt.clinic]);

  const history = recorded && recoveryApprovalHistory(fixture, realm, proposal, receipt);
  if (!history) return null;
  return <section className="panel receipt-approvals" aria-labelledby="receipt-approvals-heading">
    <h2 id="receipt-approvals-heading">Approval history</h2>
    <p className="muted">The original bookings held through the first three approvals. The fourth approval moved all four bookings in one transaction.</p>
    <a href={txLink(history[history.length - 1].hash)}>View settlement transaction</a>
    <ol>
      {history.map(event => <li key={event.hash}>
        <div className="receipt-approval-step">
          <div>
            <strong>{event.actor}</strong>
            <p>{event.action}</p>
          </div>
          {event.rejected && <span className="tag approval-rejected">Rejected</span>}
        </div>
        <a href={txLink(event.hash)}>Block {event.height.toLocaleString("en-US")} transaction</a>
      </li>)}
    </ol>
  </section>;
}
