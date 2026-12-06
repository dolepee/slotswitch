import { useEffect, useState } from "react";
import { txLink } from "./chain.ts";
import type { Proposal, Receipt } from "./chain.ts";
import { recoveryApprovalHistory, recoveryProofPath } from "./recoveryApprovalHistory.ts";

export function ReceiptApprovals({ realm, proposal, receipt }: { realm: string; proposal: Proposal; receipt: Receipt }) {
  const [fixture, setFixture] = useState<unknown>();
  const proofPath = recoveryProofPath(realm, receipt.clinic, receipt.proposal);
  useEffect(() => {
    if (!proofPath) return;
    const controller = new AbortController();
    fetch(proofPath, { signal: controller.signal })
      .then(response => response.ok ? response.json() : undefined)
      .then(value => {
        if (!controller.signal.aborted) setFixture(value);
      })
      .catch(() => { /* The receipt remains available when the supplemental evidence cannot load. */ });
    return () => controller.abort();
  }, [proofPath]);

  const history = recoveryApprovalHistory(fixture, realm, proposal, receipt);
  if (!history) return null;
  return <section className="panel receipt-approvals" aria-labelledby="receipt-approvals-heading">
    <h2 id="receipt-approvals-heading">Approval history</h2>
    <p className="muted">The original bookings held through the first three approvals. The fourth approval moved all four bookings in one transaction.</p>
    <div className="button-row">
      {proofPath === "/hosted-recovery-v5-proof.json" && <a href="/clinic-4-proof/">Read the approval proof without JavaScript</a>}
      <a href={txLink(history[history.length - 1].hash)}>View settlement transaction</a>
    </div>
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
