'use client';

/** Picks a picture. The browser refuses one that is too big before any of it is sent. */
export function ScreenshotInput({ limit }: { limit: number }) {
  return (
    <input
      id="screenshot" name="screenshot" type="file" accept="image/png,image/jpeg,image/webp"
      onChange={({ currentTarget: input }) => {
        const size = input.files?.[0]?.size ?? 0;
        input.setCustomValidity(size > limit ? 'That picture is too big. The limit is 5 MB.' : '');
        input.reportValidity();
      }}
    />
  );
}
