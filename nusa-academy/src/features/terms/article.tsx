import { termsBlocks } from "./render";

/** The filled-in terms text as headings, paragraphs and bullet lists. */
export function TermsArticleBody({ text }: { text: string }) {
  return (
    <>
      {termsBlocks(text).map((b, i) =>
        b.kind === "h" ? (
          <h2 key={i}>{b.text}</h2>
        ) : b.kind === "p" ? (
          <p key={i}>{b.text}</p>
        ) : (
          <ul key={i}>
            {b.items.map((it, j) => (
              <li key={j}>{it}</li>
            ))}
          </ul>
        ),
      )}
    </>
  );
}

export const ARTICLE_CLASS =
  "space-y-4 text-[0.95rem] leading-relaxed text-ink/90 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-ink [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5";
