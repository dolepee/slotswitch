"use strict";
(() => {
  const before = Object.freeze(["Team A", "Team B", null, null]);
  const appointments = Object.freeze([
    ["10:00", "Booth A"], ["10:15", "Booth B"], ["10:30", "Booth A"], ["10:55", "Booth B"],
  ].map(Object.freeze));

  function initial() {
    return { early: false, late: false, decision: null, holder: null, history: [] };
  }
  function available(early, late) {
    return !early ? "earlier" : !late ? "later" : "held";
  }
  function preview(early, late) {
    return early && late ? "No route remains. Recovery cannot move either booking."
      : early ? "10:30 is vetoed. If you act now, the desk will use the permitted 10:55 route."
      : late ? "10:55 is vetoed. The permitted 10:30 route is still available."
      : "Both routes are available. The floor lead will try 10:30 first.";
  }
  function settle(early, late) {
    const branch = available(early, late);
    const after = branch === "held" ? [...before] : ["Team C", "Team A", branch === "earlier" ? "Team B" : null, branch === "later" ? "Team B" : null];
    return { branch, after, booked: after.filter(Boolean).length };
  }
  function intake(decision, holder, claimedBy) {
    if (!decision || decision.branch === "held") return { allowed: false, reason: "No recovered booking for a review request.", claimedBy };
    if (decision.after[0] !== holder) return { allowed: false, reason: "Not the current confirmed holder.", claimedBy };
    if (claimedBy) return { allowed: false, reason: "A review request was already recorded for this booking.", claimedBy };
    return { allowed: true, reason: "Current confirmed holder. Practice review request recorded.", claimedBy: holder };
  }
  if (typeof exports === "object" && typeof module === "object") {
    module.exports = { before, appointments, initial, available, preview, settle, intake };
  }
  if (typeof document === "undefined") return;

  const el = Object.fromEntries([
    "start","floor","floor-title","early","late","early-state","late-state","permissions","prediction","run","reset",
    "roster-mode","booking-count","roster-note","roster-body","verdict","verdict-title","verdict-copy","verdict-side",
    "intake","try-old","try-new","try-repeat","intake-log","intake-log-title","intake-empty",
  ].map(id => [id, document.getElementById(id)]));
  let state = initial();
  let displayedAttempts = 0;

  function node(type, text, className) {
    const n = document.createElement(type);
    if (text !== undefined) n.textContent = text;
    if (className) n.className = className;
    return n;
  }
  function drawRoster(after) {
    el["roster-body"].replaceChildren();
    appointments.forEach(([time, booth], i) => {
      const tr = node("tr");
      const th = node("th", time);
      th.scope = "row";
      th.append(node("span", booth));
      const afterCell = node("td", after[i] || "Open", after[i] !== before[i] ? "changed" : "");
      if (state.decision && after[i] && after[i] !== before[i]) {
        afterCell.append(node("span", after[i] === "Team C" ? "New booking" : "Booking kept"));
      }
      tr.append(th, node("td", before[i] || "Open"), afterCell);
      el["roster-body"].append(tr);
    });
  }
  function badge(name, veto) {
    const b = el[name+"-state"];
    b.textContent = veto ? "Vetoed" : "Allowed";
    b.classList.toggle("veto", veto);
  }
  function draw() {
    const d = state.decision;
    const held = d?.branch === "held";
    el.early.checked = state.early;
    el.late.checked = state.late;
    badge("early", state.early);
    badge("late", state.late);
    el.permissions.disabled = !!d;
    el.prediction.textContent = preview(state.early, state.late);
    el.run.hidden = !!d;
    el.reset.hidden = !d;
    drawRoster(d?.after || before);
    el["booking-count"].textContent = d ? "2 → "+d.booked : "2";
    el["roster-mode"].textContent = d ? "Practice result" : "Starting roster";
    el["roster-note"].textContent = !d ? "Practice times are illustrative. Two teams already have confirmed appointments."
      : held ? "All appointments are unchanged. Nothing has been sent to Onyx."
      : "Both existing teams kept a confirmed appointment. The time and booth may change only as they approved.";
    el.verdict.hidden = !d;
    el.verdict.classList.toggle("hold", held);
    el.intake.hidden = !d || held;
    if (d) {
      el["verdict-title"].textContent = held ? "No consent. No changes." : "Two booked teams kept. One team added.";
      el["verdict-copy"].textContent = held
        ? "Both routes were vetoed. Team A and Team B keep their original appointments. Team C stays on the waitlist."
        : "The floor lead uses "+(d.branch === "later" ? "10:55 at Booth B" : "10:30 at Booth A")+" for Team B, moves Team A to 10:15, and gives Team C 10:00. The exact permissions were already in place.";
      el["verdict-side"].textContent = held ? "2 before → 2 after · Both original slots protected"
        : "2 before → 3 after · No fresh participant approval needed at the incident";
    }
    if (state.history.length < displayedAttempts) {
      el["intake-log"].replaceChildren();
      displayedAttempts = 0;
    }
    el["intake-empty"].hidden = !!state.history.length;
    state.history.slice(displayedAttempts).forEach(attempt => {
      const li = node("li", undefined, attempt.allowed ? "allowed" : "refused");
      li.append(node("strong",attempt.allowed ? "Request recorded" : "Refused"), node("span", attempt.team+". "+attempt.reason));
      el["intake-log"].append(li);
    });
    displayedAttempts = state.history.length;
    el["try-old"].disabled = state.history.some(x => x.kind === "old");
    el["try-new"].disabled = !!state.holder;
    el["try-repeat"].hidden = !state.holder;
    el["try-repeat"].disabled = state.history.some(x => x.kind === "repeat");
  }
  function check(kind, team) {
    if (!state.decision || state.decision.branch === "held" || state.history.some(x => x.kind === kind)) return;
    if (kind === "repeat" && !state.holder) return;
    const result = intake(state.decision, team, state.holder);
    state.holder = result.claimedBy;
    state.history.push({ kind, team, ...result });
    draw();
    const next = kind === "old" && !state.holder ? el["try-new"]
      : !el["try-repeat"].hidden && !el["try-repeat"].disabled ? el["try-repeat"]
      : el["intake-log-title"];
    next.focus();
  }
  el.start.addEventListener("click", () => {
    el.floor.hidden = false;
    draw();
    el["floor-title"].focus({preventScroll:true});
    el.floor.scrollIntoView({block:"start"});
  });
  el.early.addEventListener("change", () => {
    if (!state.decision) state.early = el.early.checked;
    draw();
  });
  el.late.addEventListener("change", () => {
    if (!state.decision) state.late = el.late.checked;
    draw();
  });
  el.run.addEventListener("click", () => {
    if (state.decision) return;
    state.decision = settle(state.early, state.late);
    draw();
    el["verdict-title"].focus();
  });
  el.reset.addEventListener("click", () => {
    state = initial();
    draw();
    el.early.focus();
  });
  el["try-old"].addEventListener("click", () => check("old", "Team A"));
  el["try-new"].addEventListener("click", () => check("new", "Team C"));
  el["try-repeat"].addEventListener("click", () => check("repeat", "Team C"));
})();
