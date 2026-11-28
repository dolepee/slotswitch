import { deadlineTime } from "./chain.ts";
import type { Clinic, Reservation } from "./chain.ts";
import "./recovery-workspace.css";

type WorkspaceSummary = {
  recorded: number;
  eligible: number;
  matched?: number;
  requested: number;
  tracked: number;
  exchangeOpen: boolean;
};

function jumpTo(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  const target = section.querySelector<HTMLElement>("h2") ?? section;
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  section.scrollIntoView({ block: "start" });
}

export function RecoveryWorkspace({ recorded, eligible, matched, requested, tracked, exchangeOpen }: WorkspaceSummary) {
  const availability = {
    id: "recovery-availability" as const,
    label: "Availability",
    summary: `${recorded} of ${eligible} recorded`,
    available: exchangeOpen && eligible > 0,
  };
  const plan = {
    id: "recovery-plan" as const,
    label: "Plan",
    summary: matched === undefined ? "Waiting for a calendar check" : requested === 0 ? "No requests yet" :
      `${matched} of ${requested} requests matched`,
    available: exchangeOpen && eligible > 0,
  };
  const status = {
    id: "recovery-status" as const,
    label: "Tracking",
    summary: tracked ? `${tracked} ${tracked === 1 ? "proposal" : "proposals"} tracked` : "No proposals tracked yet",
    available: true,
  };
  const planReady = matched !== undefined && (matched > 0 || (requested > 0 && recorded === eligible));
  const next = tracked > 0 || !exchangeOpen || eligible === 0 ? status : planReady ? plan : availability;
  const actions = {
    "recovery-availability": {
      heading: "Collect team availability",
      description: "Send a reply link or enter the times each team can attend.",
      button: "Open availability",
    },
    "recovery-plan": {
      heading: "Review the proposed exchanges",
      description: matched ? "Choose which moves to send to the teams for approval." :
        "See which requests still need a time.",
      button: "Review recovery plan",
    },
    "recovery-status": {
      heading: tracked ? "Follow your exchanges" : "View recovery status",
      description: tracked ? "Check outstanding approvals and share the confirmed changes with both desks." :
        "Add a confirmed proposal to follow approvals and see both rosters.",
      button: "Open recovery status",
    },
  } as const;
  const action = actions[next.id];

  return <section className="recovery-overview" aria-labelledby="recovery-next-title">
    <div className="recovery-overview-next">
      <div>
        <h2 id="recovery-next-title">{action.heading}</h2>
        <p>{action.description}</p>
      </div>
      <button className="button primary" type="button" onClick={() => jumpTo(next.id)}>{action.button}</button>
    </div>
    <nav aria-label="Recovery workspace">
      <ul className="recovery-overview-stages">
        {[availability, plan, status].map(stage => <li key={stage.id}>
          {stage.available ? <button type="button" onClick={() => jumpTo(stage.id)}>
            <span>{stage.label}</span><small>{stage.summary}</small>
          </button> : <div><span>{stage.label}</span><small>{stage.summary}</small></div>}
        </li>)}
      </ul>
    </nav>
  </section>;
}

export function RecoveryTeamSummary({ clinic, current, proposed, cutoff, settled = false }: {
  clinic: Clinic;
  current: Reservation;
  proposed?: Reservation;
  cutoff?: number;
  settled?: boolean;
}) {
  const appointments = [
    { label: settled ? "Previous appointment" : "Current appointment", slot: current },
    ...(proposed ? [{ label: settled ? "Confirmed appointment" : "Proposed appointment", slot: proposed }] : []),
  ];
  return <dl className="recovery-team-summary">
    {appointments.map(({ label, slot }) => <div key={label}>
      <dt>{label}</dt>
      <dd>
        <strong>{slot.issuer === clinic.issuers[0] ? "Desk A" : "Desk B"}</strong>{" · "}
        <time dateTime={new Date(slot.start * 1000).toISOString()}>{deadlineTime(slot.start)}</time>
      </dd>
    </div>)}
    {cutoff !== undefined && !settled && <div>
      <dt>Approval cutoff</dt>
      <dd><time dateTime={new Date(cutoff * 1000).toISOString()}>{deadlineTime(cutoff)}</time></dd>
    </div>}
  </dl>;
}
