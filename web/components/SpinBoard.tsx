import { colourOf, GROUP_SPOTS, spotName, type Spot } from '@/lib/spin-rules';

/** The numbers as on a real table: three rows of twelve, with 3, 6, 9 and so on along the top. */
const ROWS = [3, 2, 1].map((first) => Array.from({ length: 12 }, (_, i) => first + i * 3));
const DOZENS = GROUP_SPOTS.filter((spot) => spot.startsWith('D'));
const EVEN_MONEY: Spot[] = ['EVEN', 'RED', 'BLACK', 'ODD'];

type Props = {
  /** Spots on the ticket being made. */
  picked?: Spot[];
  onPick?: (spot: Spot) => void;
  disabled?: boolean;
  /** Where the ball stopped, to mark it. */
  result?: number | null;
};

/** The table to bet on. Without `onPick` it is only a picture of the table. */
export function SpinBoard({ picked = [], onPick, disabled, result }: Props) {
  const cell = (spot: Spot, label: React.ReactNode, className: string, style?: React.CSSProperties) => {
    const on = picked.includes(spot);
    const won = result != null && spot === `N${result}`;
    const classes = `spin-cell ${className}${on ? ' spin-on' : ''}${won ? ' spin-won' : ''}`;
    return onPick ? (
      <button
        key={spot} type="button" className={classes} style={style} disabled={disabled} aria-pressed={on}
        aria-label={spotName(spot)} onClick={() => onPick(spot)}
      >
        {label}
      </button>
    ) : (
      <span key={spot} className={classes} style={style}>{label}</span>
    );
  };
  return (
    <div className="spin-board" role={onPick ? 'group' : undefined} aria-label="Spin table">
      {cell('N0', '0', 'spin-green spin-zero', { gridRow: '1 / 4', gridColumn: 1 })}
      {ROWS.flatMap((row, r) => row.map((n, c) => cell(`N${n}`, n, `spin-${colourOf(n)}`, { gridRow: r + 1, gridColumn: c + 2 })))}
      {DOZENS.map((spot, i) => cell(spot, spotName(spot), 'spin-outside', { gridRow: 4, gridColumn: `${2 + i * 4} / span 4` }))}
      {EVEN_MONEY.map((spot, i) => cell(
        spot,
        spot === 'RED' || spot === 'BLACK'
          ? <><span className={`spin-diamond spin-diamond-${spot.toLowerCase()}`} aria-hidden="true" /><span className="unseen">{spotName(spot)}</span></>
          : spotName(spot),
        'spin-outside', { gridRow: 5, gridColumn: `${2 + i * 3} / span 3` },
      ))}
    </div>
  );
}
