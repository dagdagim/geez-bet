import { LETTERS, linesDone } from '@/lib/bingo-rules';

type Props = {
  card: number;
  /** The 25 squares row by row, 0 for the free middle. */
  grid: number[];
  /** Balls drawn so far: their squares are marked, and completed lines stand out. */
  drawn?: number[];
  size?: 'big' | 'small';
};

/** A bingo card: B I N G O over five columns. */
export function BingoCard({ card, grid, drawn = [], size = 'big' }: Props) {
  const lines = linesDone(grid, drawn);
  const inLine = new Set(lines.flat());
  return (
    <div className={`bingo-card bingo-card-${size}`}>
      <p className="bingo-card-title">
        <span>Card {card}</span>
        {drawn.length > 0 && <span>{lines.length === 1 ? '1 line' : `${lines.length} lines`}</span>}
      </p>
      <div className="bingo-grid" role="img" aria-label={`Card ${card}: ${grid.filter(Boolean).join(', ')}`}>
        {LETTERS.map((letter) => <span key={letter} className={`bingo-head bingo-${letter}`}>{letter}</span>)}
        {grid.map((n, i) => {
          const look = ['bingo-square'];
          if (n === 0) look.push('bingo-free');
          else if (drawn.includes(n)) look.push('bingo-hit');
          if (inLine.has(i)) look.push('bingo-line');
          return <span key={i} className={look.join(' ')}>{n === 0 ? '★' : n}</span>;
        })}
      </div>
    </div>
  );
}
