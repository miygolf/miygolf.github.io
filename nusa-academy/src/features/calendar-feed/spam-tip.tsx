/** Help for the first invitation landing in Gmail's Spam folder (Gmail never adds those to the calendar). */
export function SpamTip({ sender }: { sender: string }) {
  return (
    <div
      className="space-y-1 rounded-xl border border-mist bg-paper p-3 text-xs text-slate"
      data-testid="spam-tip"
    >
      <p className="font-semibold text-ink">
        Not in your calendar? Check Spam first.
      </p>
      <p>
        Open the invitation in Gmail’s <strong>Spam</strong> folder, tap{" "}
        <strong>Not spam</strong>, then <strong>Yes</strong> to add the lesson.
        Save{" "}
        {sender ? (
          <strong className="text-ink">{sender}</strong>
        ) : (
          "the academy’s email"
        )}{" "}
        to your contacts so the next ones go straight to your inbox and
        calendar.
      </p>
      <p>
        Still not added by itself? Google Calendar → Settings →{" "}
        <strong>Event settings</strong> →{" "}
        <strong>Add invitations to my calendar</strong> → “From everyone”.
      </p>
    </div>
  );
}
