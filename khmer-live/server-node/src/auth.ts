import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { parseAccessCodes, type Config } from './config.ts';

/** Device tokens: base64url(JSON payload) + '.' + HMAC-SHA256. No user accounts, no personal data. */
export interface TokenPayload { name: string; exp: number; }

export class Auth {
  private codes: Map<string, string>;
  private secret: string;
  /** development convenience: with no ACCESS_CODES configured, the code "000000" works (never in production). */
  readonly open: boolean;

  constructor(private cfg: Config) {
    this.codes = parseAccessCodes(cfg.ACCESS_CODES);
    this.secret = cfg.TOKEN_SECRET || randomBytes(32).toString('hex');
    this.open = cfg.APP_ENV !== 'production' && this.codes.size === 0;
    if (this.open) this.codes.set('000000', 'dev');
  }

  login(code: string): string | null {
    let name: string | null = null;
    for (const [c, n] of this.codes) if (safeEq(c, code.trim())) name = n; // constant-time over all codes
    if (!name) return null;
    return this.sign({ name, exp: Date.now() + this.cfg.TOKEN_DAYS * 86_400_000 });
  }

  sign(p: TokenPayload): string {
    const body = Buffer.from(JSON.stringify(p)).toString('base64url');
    return body + '.' + this.mac(body);
  }

  verify(token: string | undefined): TokenPayload | null {
    if (!token) return null;
    const [body, sig] = token.split('.');
    if (!body || !sig || !safeEq(sig, this.mac(body))) return null;
    try {
      const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as TokenPayload;
      return typeof p.exp === 'number' && p.exp > Date.now() ? p : null;
    } catch { return null; }
  }

  private mac(body: string): string {
    return createHmac('sha256', this.secret).update(body).digest('base64url');
  }
}

function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
