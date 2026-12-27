/**
 * Slows down guessing of PINs and passwords (ARCHITECTURE 8.4). After `FREE_ATTEMPTS` wrong tries
 * an account waits one minute, then twice as long after each further wrong try, up to 15 minutes.
 * Counts are kept in memory, so they are per API process and start again when it restarts.
 */
export const FREE_ATTEMPTS = 5;
const FIRST_WAIT_MS = 60 * 1000;
const MAX_WAIT_MS = 15 * 60 * 1000;
/** A quiet day clears an account's count. */
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;

interface Entry {
  failures: number;
  lastAt: number;
  blockedUntil: number;
}

export class LoginLimiter {
  private readonly entries = new Map<string, Entry>();

  /**
   * Counts a try for `account` before its secret is checked, so parallel tries cannot slip
   * through. Returns 0 when the try may go ahead, otherwise the seconds left to wait.
   */
  begin(account: string, nowMs: number): number {
    const old = this.entries.get(account);
    const entry =
      old && nowMs - old.lastAt < FORGET_AFTER_MS
        ? old
        : { failures: 0, lastAt: nowMs, blockedUntil: 0 };
    if (entry.blockedUntil > nowMs) return Math.ceil((entry.blockedUntil - nowMs) / 1000);
    entry.failures += 1;
    entry.lastAt = nowMs;
    if (entry.failures >= FREE_ATTEMPTS) {
      const wait = FIRST_WAIT_MS * 2 ** (entry.failures - FREE_ATTEMPTS);
      entry.blockedUntil = nowMs + Math.min(MAX_WAIT_MS, wait);
    }
    this.entries.set(account, entry);
    return 0;
  }

  /** The secret was right: the account starts afresh. */
  succeeded(account: string): void {
    this.entries.delete(account);
  }
}
