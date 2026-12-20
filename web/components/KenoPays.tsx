import { decimal } from '@/lib/format';

/** What Keno pays for each 1 staked, by how many numbers were picked and how many came up. */
export function KenoPays({ pays }: { pays: number[][] }) {
  const picks = pays.map((_, i) => i).slice(1);
  return (
    <section className="panel">
      <h2>What it pays for 1 birr</h2>
      <div className="scroll">
        <table className="keno-pays">
          <thead>
            <tr><td /><th colSpan={picks.length}>Numbers picked</th></tr>
            <tr><th scope="col">Right</th>{picks.map((n) => <th key={n} scope="col">{n}</th>)}</tr>
          </thead>
          <tbody>
            {picks.map((hits) => (
              <tr key={hits}>
                <th scope="row">{hits}</th>
                {picks.map((n) => <td key={n}>{pays[n][hits] ? times(pays[n][hits]) : ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const times = (odds: number) => (odds % 100 === 0 ? (odds / 100).toLocaleString('en-US') : decimal(odds));
