'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="panel page">
      <h1>This page didn’t load</h1>
      <p>Something went wrong on our side. Any bets already placed are saved.</p>
      <button type="button" className="button" onClick={reset}>Try again</button>
    </section>
  );
}
