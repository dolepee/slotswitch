import { useState } from "react";

export function ShareLink({ value, label }: { value: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Link copied.");
    } catch { setFeedback("Select the link below to copy it."); }
  }
  return <div className="recovery-share">
    <button className="button secondary" type="button" onClick={copy}>{label}</button>
    {feedback && <p className="caption" role="status">{feedback}</p>}
    <label>Shareable link<input aria-label={label + " address"} readOnly value={value} onFocus={event => event.currentTarget.select()} /></label>
  </div>;
}
