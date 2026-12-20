import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="wrap">
      <section className="panel page">
        <h1>There is nothing here</h1>
        <p>The address may be wrong, or the race may not have finished yet. <Link href="/">Go to the races</Link></p>
      </section>
    </main>
  );
}
