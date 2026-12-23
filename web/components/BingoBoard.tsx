import { LETTERS } from '@/lib/bingo-rules';

/** All 75 balls in five rows, one for each letter. Drawn balls light up, the latest brightest. */
export function BingoBoard({ drawn = [] }: { drawn?: number[] }) {
  const latest = drawn.at(-1);
  return (
    <div className="bingo-board" role="img" aria-label={drawn.length > 0 ? `Balls drawn: ${drawn.join(', ')}` : 'Balls 1 to 75'}>
      {LETTERS.map((letter, row) => (
        <div key={letter} className="bingo-row">
          <span className={`bingo-head bingo-${letter}`}>{letter}</span>
          {Array.from({ length: 15 }, (_, i) => {
            const n = row * 15 + i + 1;
            return (
              <span key={n} className={`bingo-ball${drawn.includes(n) ? ' bingo-drawn' : ''}${n === latest ? ' bingo-new' : ''}`}>{n}</span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
