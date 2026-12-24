/** Keys to press, in order, and what they do. */
export type KeyHelp = [keys: string[], text: string];

type Props = {
  /** The number typed so far. */
  typed: string;
  error: string;
  /** What has been chosen so far, for a bet that needs more keys. */
  held?: React.ReactNode;
  help: KeyHelp[];
  /** The line shown when nothing has been typed. */
  hint?: string;
};

const ENDING: KeyHelp[] = [
  [['Enter'], 'Go to the stake. Type it, then Enter prints the ticket'],
  [['Backspace'], 'Takes back the last digit typed'],
  [['Esc'], 'Cancels what is being typed, or leaves the stake box'],
];

/** The ticket's keyboard shortcuts: what has been typed, and a short list of the keys. */
export function KeyBar({ typed, error, held, help, hint = 'Shortcuts: type a number, then a key.' }: Props) {
  return (
    <div className="keybar">
      <p className="keybar-now" aria-live="polite">
        {typed || held ? (
          <>
            {typed && <>Typed <strong className="keybar-typed">{typed}</strong> </>}
            {held}
          </>
        ) : (
          <span className="muted">{hint}</span>
        )}
      </p>
      {error && <p className="notice bad keybar-error" role="alert">{error}</p>}
      {/* Folded: the cashier opens it with the arrow when they want to see the keys. */}
      <details className="keybar-help">
        <summary>Keys</summary>
        <ul>
          {[...help, ...ENDING].map(([keys, text]) => (
            <li key={keys.join()}>
              <span>{keys.map((key, i) => <kbd key={i}>{key}</kbd>)}</span> {text}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
