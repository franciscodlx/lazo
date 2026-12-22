import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuditTrail } from '../../application/audit.ts';
import type { AuditAction } from '../../domain/audit.ts';
import { readCookie, SESSION_COOKIE } from './staff-session.ts';

/** Which staff calls change something, by method and path (ids replaced). ADR 0014. */
const AUDITED: Readonly<Record<string, AuditAction>> = {
  'POST /session': 'staff.signed_in',
  'DELETE /session': 'staff.signed_out',
  'POST /residents': 'resident.registered',
  'PUT /residents/:id': 'resident.corrected',
  'POST /residents/:id/presence': 'resident.presence_changed',
  'POST /requests/:id/ask': 'request.asked',
  'POST /requests/:id/answer': 'request.answered',
  'POST /requests/:id/close': 'request.closed',
  'PUT /facts': 'facts.updated',
  'POST /intake/photo': 'intake.read',
  'POST /intake/voice': 'intake.read',
  'POST /intake/text': 'intake.read',
  'POST /emergency/close': 'emergency.closed',
};

const short = (text: string) => createHash('sha256').update(text).digest('base64url').slice(0, 10);

/** The route without its ids, and the id it names (an opaque UUID, never a name). */
export function auditKey(method: string, url: string): { key: string; id?: string } {
  const path = (url.split('?')[0] ?? '').replace(/^\/api\/staff/, '');
  const found = /^\/(residents|requests)\/([^/]+)/.exec(path);
  const id = found?.[2];
  const pattern = found === null ? path : path.replace(/^\/(residents|requests)\/[^/]+/, '/$1/:id');
  return id === undefined ? { key: `${method} ${pattern}` } : { key: `${method} ${pattern}`, id };
}

/**
 * Records every staff change once the response is sent. The actor is a fingerprint of the session
 * (or, for a failed sign-in, of the address), never the token or the address itself.
 */
export function auditStaff(audit: AuditTrail) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.on('finish', () => {
      try {
        record();
      } catch (error) {
        // The response is already sent: a failed audit write must never take the server down.
        // eslint-disable-next-line no-console -- the operator must see it in the server log
        console.error('audit: could not record a staff action', error);
      }
    });
    const record = () => {
      const { key, id } = auditKey(req.method, req.originalUrl);
      const action = AUDITED[key];
      if (action === undefined) return;
      const token =
        readCookie(req.get('cookie'), SESSION_COOKIE) ?? (res.locals['staffToken'] as string | undefined);
      if (key === 'POST /session' && res.statusCode === 401) {
        audit.record({ action: 'staff.sign_in_failed', actor: `ip-${short(req.ip ?? 'unknown')}` });
        return;
      }
      if (res.statusCode >= 300) return;
      const subject =
        id ??
        (res.locals['auditSubject'] as string | undefined) ??
        (action === 'intake.read' ? key.split('/').at(-1) : undefined);
      audit.record({ action, subject, actor: token === undefined ? undefined : `s-${short(token)}` });
    };
    next();
  };
}
