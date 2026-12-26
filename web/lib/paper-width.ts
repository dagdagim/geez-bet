// The width of the printer's paper, kept in the browser as each computer has its own printer.
const listeners = new Set<() => void>();
export const paperWidth = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  read: () => (localStorage.getItem('paper') === '58' ? (58 as const) : (80 as const)),
  set(width: string) {
    localStorage.setItem('paper', width);
    listeners.forEach((listener) => listener());
  },
};

/**
 * What a thermal printer prints across each paper, in mm: 384 and 576 dots at 8 dots a mm (203 dpi). A slip wider
 * than this is shrunk to fit, and then a barcode's bars no longer fall on whole dots: they come out thin and uneven,
 * and many tickets won't scan.
 */
export const PRINTABLE = { 58: 48, 80: 72 } as const;
/** The width to give a slip, inside the 1 mm sides that .paper has, so that it is printed as it is. */
export const slipWidth = (paper: 58 | 80) => `${PRINTABLE[paper] - 2}mm`;
/** The narrowest bar of a barcode, in mm: a whole number of printer dots, 3 and 4. */
export const MODULE = { 58: 0.375, 80: 0.5 } as const;
/** Code 128 needs this many modules of white on each side to be found. */
export const QUIET_ZONE = 10;
