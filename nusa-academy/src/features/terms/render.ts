/**
 * Terms & conditions text. The academy writes it in Settings as plain text:
 *   "## Heading" starts a section, "- item" is a bullet, other lines are
 *   paragraphs. Words in braces are filled from the settings when shown.
 */

export type TermsValues = {
  academy: string;
  cancel_window_hours: number;
  reschedule_window_hours: number;
  late_fee_percent: number;
  package_late_cancel: string;
  package_no_show: string;
};

export const PLACEHOLDERS: { key: keyof TermsValues; means: string }[] = [
  { key: "academy", means: "the academy's name" },
  { key: "cancel_window_hours", means: "Booking rules → cancellation window (hours)" },
  { key: "reschedule_window_hours", means: "Booking rules → reschedule window (hours)" },
  { key: "late_fee_percent", means: "Booking rules → late cancellation fee (%)" },
  { key: "package_late_cancel", means: "what a late cancellation costs a package lesson (Lesson credits setting)" },
  { key: "package_no_show", means: "what a no-show costs a package lesson (Lesson credits setting)" },
];

export function fillTerms(body: string, v: TermsValues): string {
  return body.replace(/\{([a-z_]+)\}/g, (all, key: string) => (key in v ? String(v[key as keyof TermsValues]) : all));
}

export type TermsBlock = { kind: "h"; text: string } | { kind: "p"; text: string } | { kind: "ul"; items: string[] };

export function termsBlocks(text: string): TermsBlock[] {
  const out: TermsBlock[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith("## ")) {
      flush();
      out.push({ kind: "h", text: line.slice(3).trim() });
    } else if (line.startsWith("- ")) {
      flush();
      const last = out[out.length - 1];
      if (last?.kind === "ul") last.items.push(line.slice(2).trim());
      else out.push({ kind: "ul", items: [line.slice(2).trim()] });
    } else {
      para.push(line);
    }
  }
  flush();
  return out;
}
