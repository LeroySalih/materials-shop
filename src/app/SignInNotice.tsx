import { useEffect, useRef } from "react";

/**
 * Shown to a pupil at every sign-in, and to a guest before they play, in place of the page, where the
 * country is the UK or not known (design rule 35; UMS says which). The words and the link are the
 * rule's own: don't change them. Who opens the link is not recorded.
 */
export function SignInNotice({ onSeen }: { onSeen: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="notice-h">
        <h1 id="notice-h" ref={heading} tabIndex={-1}>
          Before you start
        </h1>
        <p>
          Answers may not be monitored by humans. If you are worried or do not feel safe, talk to an adult you trust or contact{" "}
          <a href="https://www.childline.org.uk" target="_blank" rel="noopener noreferrer">
            Childline
          </a>
          .
        </p>
        <button type="button" className="btn" onClick={onSeen}>
          OK
        </button>
      </section>
    </main>
  );
}
