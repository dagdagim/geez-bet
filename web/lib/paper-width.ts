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
