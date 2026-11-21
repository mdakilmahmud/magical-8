/** The seat a browser holds in a room. The token never leaves this device. */
export interface Seat {
  pin: string;
  playerId: string;
  token: string;
}

const ACTIVE_KEY = "magical8:activeRoomPin";
const seatKey = (pin: string) => `magical8:${pin}:seat`;

function read(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function write(storage: Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Private browsing can block storage. The seat still works until reload.
  }
}

export function saveSeat(seat: Seat): void {
  const value = JSON.stringify(seat);
  // The tab copy wins, so two tabs on one device can hold different seats.
  write(sessionStorage, seatKey(seat.pin), value);
  write(localStorage, seatKey(seat.pin), value);
  write(localStorage, ACTIVE_KEY, seat.pin);
}

export function loadSeat(pin: string): Seat | null {
  const raw = read(sessionStorage, seatKey(pin)) ?? read(localStorage, seatKey(pin));
  if (!raw) return null;

  try {
    const seat = JSON.parse(raw) as Partial<Seat>;
    if (seat.pin === pin && typeof seat.playerId === "string" && typeof seat.token === "string") {
      return { pin, playerId: seat.playerId, token: seat.token };
    }
  } catch {
    // Fall through and forget the broken entry.
  }

  clearSeat(pin);
  return null;
}

export function clearSeat(pin: string): void {
  write(sessionStorage, seatKey(pin), null);
  write(localStorage, seatKey(pin), null);
  if (read(localStorage, ACTIVE_KEY) === pin) write(localStorage, ACTIVE_KEY, null);
}

/** The room this device was last in, if its seat is still stored. */
export function lastActivePin(): string | null {
  const pin = read(localStorage, ACTIVE_KEY);
  return pin && /^\d{6}$/.test(pin) && loadSeat(pin) ? pin : null;
}

const NAME_KEY = "magical8:name";

export function savedName(): string {
  return read(localStorage, NAME_KEY) ?? "";
}

export function rememberName(name: string): void {
  write(localStorage, NAME_KEY, name);
}
