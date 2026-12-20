'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { check, pay, type TicketReply } from '@/app/ticket-actions';
import { prepareReader, readFrame, readPhoto } from '@/lib/read-barcode';
import { Answer } from './Answer';

const AGAIN = 2000; // ms a ticket has to be out of sight before it is read again
const never = () => () => {};

const openCamera = () => navigator.mediaDevices.getUserMedia({
  video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
});

/**
 * Checks tickets with the phone's camera: live where the browser allows it, and otherwise from a photo.
 * `securePort` is where `npm run phone` has the same site over HTTPS.
 */
export function PhoneScanner({ securePort }: { securePort?: string }) {
  // Browsers only give pages live video over HTTPS. Null until the page has woken up.
  const canFilm = useSyncExternalStore<boolean | null>(never, () => Boolean(navigator.mediaDevices?.getUserMedia), () => null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState('');
  const [answer, setAnswer] = useState<TicketReply | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, start] = useTransition();
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => void prepareReader().catch(() => {}), []); // asked for again at the first scan

  const lookUp = useCallback((code: string) => {
    navigator.vibrate?.(80);
    setProblem('');
    start(async () => setAnswer(await check(code)));
  }, []);

  // The camera is on from the start, and whenever `filming` is.
  const [filming, setFilming] = useState(true);
  useEffect(() => {
    if (!canFilm || !filming) return;
    let gone = false;
    let opened: MediaStream | undefined;
    const close = () => opened?.getTracks().forEach((track) => track.stop());
    openCamera().then((stream) => {
      opened = stream;
      if (gone) close();
      else setStream(stream);
    }, () => {
      if (gone) return;
      setFilming(false);
      setProblem('The camera can’t be used. Allow it in the browser and start it again, or take a photo of the barcode.');
    });
    return () => {
      gone = true;
      close();
      setStream(null);
    };
  }, [canFilm, filming]);

  const readFile = async (input: HTMLInputElement) => {
    const photo = input.files?.[0];
    if (!photo) return;
    setProblem('');
    setReading(true);
    try {
      const code = await readPhoto(photo);
      if (code) lookUp(code);
      else setProblem('No ticket barcode found. Hold the phone straight, get closer, and keep the whole barcode sharp.');
    } catch {
      setProblem('That photo could not be read. Try again.');
    }
    setReading(false);
    input.value = ''; // so that the same photo can be chosen again
  };

  // Looks at the live picture a few times a second, except while an answer is showing.
  const waiting = busy || answer !== null;
  const paused = useRef(waiting);
  paused.current = waiting;
  useEffect(() => {
    if (!stream) return;
    const film = video.current!;
    film.srcObject = stream;
    film.play().catch(() => {}); // the page was left
    let last = { code: '', at: 0 };
    let turn = 0;
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    const look = async () => {
      if (!paused.current && film.videoWidth > 0) {
        const code = await readFrame(film, turn++).catch(() => null);
        if (gone) return;
        if (code) {
          const seen = code === last.code && Date.now() - last.at < AGAIN;
          last = { code, at: Date.now() };
          if (!seen) {
            paused.current = true; // until the answer has been read
            lookUp(code);
          }
        }
      } else if (last.code) {
        last.at = Date.now(); // it is most likely still in front of the camera
      }
      timer = setTimeout(look, 60);
    };
    void look();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [stream, lookUp]);

  return (
    <div className="phone-scan">
      {stream ? (
        <>
          <div className="viewfinder">
            <video ref={video} playsInline muted aria-label="What the camera sees" />
          </div>
          <p>Point the camera at the barcode. It shows by itself whether the ticket has won or lost.</p>
          <button type="button" className="button secondary wide" onClick={() => setFilming(false)}>Stop the camera</button>
        </>
      ) : canFilm === null || (canFilm && filming) ? (
        <p role="status">Starting the camera. If the phone asks, allow it.</p>
      ) : (
        <>
          {canFilm && (
            <button type="button" className="button wide" onClick={() => { setProblem(''); setFilming(true); }}>
              Start the camera
            </button>
          )}
          {!canFilm && securePort && (
            <>
              <a className="button wide" href={`https://${location.hostname}:${securePort}/scan`}>Open the live camera</a>
              <p className="muted">
                The first time, the phone says the connection is not private. That is this computer’s own address, so
                choose Advanced (on iPhone: Show Details), and then go on to the site.
              </p>
            </>
          )}
          <label className={canFilm || securePort ? 'button secondary wide photo' : 'button wide photo'}>
            {reading || busy ? 'One moment…' : 'Take a photo of the barcode'}
            <input
              type="file" accept="image/*" capture="environment" className="unseen" disabled={reading || busy}
              onChange={(event) => readFile(event.currentTarget)}
            />
          </label>
        </>
      )}
      {problem && <p className="notice bad" role="alert">{problem}</p>}
      {answer && (
        <Answer
          answer={answer} busy={busy} onClose={() => setAnswer(null)}
          onPay={(ticket) => start(async () => setAnswer(await pay(ticket.code)))}
        />
      )}
    </div>
  );
}
