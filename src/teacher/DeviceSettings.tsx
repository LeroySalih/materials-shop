// The callback URL for games played on this device (docs/CALLBACK.md). It used to sit on the start
// screen for signed-in staff; it is a teacher's setting, so it lives on the teacher page.
import { useId, useState } from "react";
import { isAllowedCallbackUrl } from "../app/config";
import { pendingCount } from "../results/callback";

export function DeviceSettings({ value, fallback, onChange }: { value: string; fallback: string; onChange: (url: string) => void }) {
  const [draft, setDraft] = useState(value);
  const id = useId();
  const valid = draft === "" || isAllowedCallbackUrl(draft);
  const pending = pendingCount();
  return (
    <details className="devicesettings" open={Boolean(value) || undefined}>
      <summary>Settings for this device</summary>
      <label className="field" htmlFor={`${id}-cb`}>
        Send finished games to (callback URL)
        <input
          id={`${id}-cb`}
          type="url"
          inputMode="url"
          placeholder={fallback || "https://results.example.org/materials-shop"}
          value={draft}
          aria-invalid={!valid}
          aria-describedby={`${id}-cb-help`}
          onChange={(e) => setDraft(e.target.value.trim())}
          onBlur={() => valid && onChange(draft)}
        />
      </label>
      <p className="hint" id={`${id}-cb-help`}>
        {!valid
          ? "Use an https:// address."
          : draft
            ? "Games played on this device are sent here, with the game link's token (or, with DINO sign-in, the pupil's DINO token)."
            : fallback
              ? `Leave empty to use the school default: ${fallback}`
              : "Leave empty to send nothing."}
        {pending > 0 ? ` ${pending} result${pending === 1 ? " is" : "s are"} waiting to be sent.` : ""}
      </p>
    </details>
  );
}
