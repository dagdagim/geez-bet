import { TIER_NAME, tierChance } from '@/lib/bingo-rules';
import { decimal } from '@/lib/format';

/** What a card pays for each 1 staked, by how many lines it completes. */
export function BingoPays({ pays }: { pays: number[] }) {
  return (
    <section className="panel">
      <h2>What a card pays for 1 birr</h2>
      <table className="bingo-pays">
        <thead>
          <tr><th scope="col">Lines</th><th scope="col" className="num">Pays</th><th scope="col" className="num">About 1 card in</th></tr>
        </thead>
        <tbody>
          {pays.map((odds, tier) => tier > 0 && (
            <tr key={tier}>
              <th scope="row">{TIER_NAME[tier]}</th>
              <td className="num"><strong>{times(odds)}</strong></td>
              <td className="num">{Math.round(1 / tierChance(tier)).toLocaleString('en-US')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        A line is a full row, column or diagonal. The star in the middle counts as drawn. 35 of the 75 balls are drawn.
      </p>
    </section>
  );
}

const times = (odds: number) => `${odds % 100 === 0 ? (odds / 100).toLocaleString('en-US') : decimal(odds)}×`;
