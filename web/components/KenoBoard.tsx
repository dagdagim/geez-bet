import { NUMBERS } from '@/lib/keno-rules';

const ALL = Array.from({ length: NUMBERS }, (_, i) => i + 1);

type Props = {
  picked?: number[];
  /** The numbers drawn so far. */
  drawn?: number[];
  /** Without it, the board is only to look at. */
  onPick?: (n: number) => void;
  disabled?: boolean;
};

export function KenoBoard({ picked = [], drawn = [], onPick, disabled }: Props) {
  return (
    <div className="keno-board" role="group" aria-label="Numbers 1 to 80">
      {ALL.map((n) => {
        const look = `keno-cell${drawn.includes(n) ? ' keno-drawn' : ''}${drawn.at(-1) === n ? ' keno-new' : ''}`;
        return onPick ? (
          <button key={n} type="button" className={look} aria-pressed={picked.includes(n)} disabled={disabled} onClick={() => onPick(n)}>
            {n}
          </button>
        ) : (
          <span key={n} className={picked.includes(n) ? `${look} keno-picked` : look}>{n}</span>
        );
      })}
    </div>
  );
}
