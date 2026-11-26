import { useState } from "react";
import type { CSSProperties } from "react";

const slots = [
  { time: "10:00", desk: "Desk A" },
  { time: "10:15", desk: "Desk B" },
  { time: "10:30", desk: "Desk A" },
];

const moves = [
  { team: "A", from: 0, to: 1, bend: "28%" },
  { team: "B", from: 1, to: 2, bend: "52%" },
  { team: "C", from: 2, to: 0, bend: "76%" },
];

const rowCenter = (index: number) => `${(index + .5) / slots.length * 100}%`;

export function ExchangeMap() {
  const [focused, setFocused] = useState<string>();
  const selected = moves.find(move => move.team === focused);
  const from = selected && slots[selected.from];
  const to = selected && slots[selected.to];

  return <section className="exchange-map" aria-labelledby="example-title">
    <div className="route-top">
      <div><h2 id="example-title">How three teams trade times</h2>
        <p>One exchange moves all three bookings after every team approves.</p></div>
      <span className="route-example">Example</span>
    </div>
    <div className="route-grid" role="group" aria-label="Example appointments in WAT">
      <h3 className="route-origin-label">Current booking</h3>
      <h3 className="route-destination-label">Requested booking</h3>
      <ol className="route-stops route-origins" aria-label="Current bookings">
        {slots.map((slot, index) => {
          const { team } = moves[index];
          return <li key={slot.time} className={`route-stop team-${team}${focused === team ? " route-selected" : ""}`}>
            <span className="route-slot"><time>{slot.time}</time><small>{slot.desk}</small></span>
            <strong>Team {team}</strong>
          </li>;
        })}
      </ol>
      <div className="route-tracks" aria-hidden="true">
        {moves.map(({ team, from, to, bend }) => <div key={team}
          className={`route-line team-${team}${focused && focused !== team ? " route-muted" : ""}`}
          style={{ "--from": `calc(${rowCenter(from)} - 4px)`, "--to": `calc(${rowCenter(to)} + 4px)`, "--bend": bend } as CSSProperties}>
          <i className="route-start" /><i className="route-bend" /><i className="route-end" />
        </div>)}
      </div>
      <ol className="route-stops route-destinations" aria-label="Requested bookings">
        {slots.map((slot, index) => {
          const move = moves.find(item => item.to === index);
          if (!move) return null;
          return <li key={slot.time} className={`route-stop team-${move.team}${focused === move.team ? " route-selected" : ""}`}>
            <span className="route-slot"><time>{slot.time}</time><small>{slot.desk}</small></span>
            <strong>Team {move.team}</strong>
          </li>;
        })}
      </ol>
    </div>
    <div className="route-controls" role="group" aria-label="Trace a team’s move">
      {moves.map(({ team }) => <button key={team} type="button" className={`route-filter team-${team}`} aria-pressed={focused === team}
        onClick={() => setFocused(focused === team ? undefined : team)}>Team {team}</button>)}
    </div>
    <p className="route-summary" role="status">{selected && from && to ?
      `Team ${selected.team} requested ${to.time} at ${to.desk}, from ${from.time} at ${from.desk}.` :
      "Choose a team to highlight its move. Times in WAT."}</p>
  </section>;
}
