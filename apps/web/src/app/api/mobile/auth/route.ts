import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createBearerToken, getBearerUser, SELF_SIGNUP_ROLE } from '@/lib/auth';
import { sendMail, verificationEmail } from '@/lib/mailer';
import { hashPassword, validatePasswordStrength, verifyPassword } from '@/lib/password';
import {
  clearLoginAttempts,
  clientIp,
  codeEmailLimits,
  loginLimits,
  takeAttempt,
  TOO_MANY_LOGINS,
} from '@/lib/rate-limit';
import { issueVerificationCode, verifyCode } from '@/lib/tokens';

type AccountUser = { id: string; email: string; firstName: string; lastName: string };

function signedIn(user: AccountUser) {
  return NextResponse.json({
    token: createBearerToken(user.id),
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
    },
  });
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

/**
 * Emails a code and tells the app to ask for it.
 *
 * Deliberately not a 2xx. App versions already installed treat any 2xx from
 * sign-up as "signed in" and would store a missing token; on an error status
 * they show `error`, so that text has to make sense on its own.
 */
async function requireVerification(email: string, ip: string) {
  if (!(await takeAttempt(codeEmailLimits(email, ip)))) {
    return fail('Too many codes requested. Wait 15 minutes and try again.', 429);
  }
  const code = await issueVerificationCode(email);
  const sent = await sendMail({ to: email, ...verificationEmail(code) });
  if (!sent.ok) {
    return fail('We could not send the verification email. Please try again shortly.', 502);
  }
  return NextResponse.json(
    {
      error:
        'We emailed you a 6-digit code. Enter it to finish — if this app does not ask for it, sign in on the EasyDel website once to verify, then sign in here.',
      needsVerification: true,
      email,
    },
    { status: 403 },
  );
}

export async function GET(request: Request) {
  const user = await getBearerUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ user });
}

export async function POST(request: Request) {
  let body: {
    mode?: 'login' | 'signup' | 'verify';
    email?: string;
    password?: string;
    code?: string;
    firstName?: string;
    lastName?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return fail('Invalid request body.', 400);
  }

  const mode = body.mode === 'signup' || body.mode === 'verify' ? body.mode : 'login';
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const ip = clientIp(request.headers);

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return fail('Enter a valid email address.', 400);
  }

  if (mode === 'login' || mode === 'verify') {
    if (!password) return fail('Enter your password.', 400);
    if (!(await takeAttempt(loginLimits(email, ip)))) return fail(TOO_MANY_LOGINS, 429);

    const user = await db.user.findUnique({ where: { email } });
    // Runs even with no such user, so the reply takes as long either way.
    const passwordOk = await verifyPassword(password, user?.passwordHash ?? null);
    if (!user || !passwordOk) return fail('Incorrect email or password.', 401);
    await clearLoginAttempts(email, ip);

    if (mode === 'login') {
      return user.emailVerified ? signedIn(user) : requireVerification(email, ip);
    }

    // Verifying needs the password as well as the code: otherwise someone who
    // re-registers an address could have its real owner confirm their password.
    if (!user.emailVerified) {
      const outcome = await verifyCode(email, String(body.code ?? '').replace(/\D/g, ''));
      if (!outcome.ok) {
        const messages = {
          'not-found': 'No active code for that address. Request a new one.',
          expired: 'That code has expired. Request a new one.',
          'too-many-attempts': 'Too many incorrect attempts. Request a new code.',
          incorrect: 'That code is not correct. Check it and try again.',
        };
        return fail(messages[outcome.reason], 400);
      }
      await db.user.update({
        where: { id: user.id },
        data: { emailVerified: true, emailVerifiedAt: new Date() },
      });
    }
    return signedIn(user);
  }

  // Mobile sign-up
  const firstName = String(body.firstName ?? '').trim();
  const lastName = String(body.lastName ?? '').trim();
  if (!firstName) return fail('First name is required.', 400);
  const weak = validatePasswordStrength(password, password);
  if (weak) return fail(weak, 400);

  const existing = await db.user.findUnique({
    where: { email },
    select: { id: true, emailVerified: true },
  });
  if (existing?.emailVerified) {
    return fail('An account with this email already exists. Please sign in instead.', 409);
  }

  const passwordHash = await hashPassword(password);
  if (existing) {
    // Never verified, so this is the same person resuming a half-done sign-up.
    await db.user.update({
      where: { id: existing.id },
      data: { firstName, lastName, passwordHash },
    });
  } else {
    await db.user.create({
      data: {
        email,
        passwordHash,
        firstName,
        lastName,
        role: SELF_SIGNUP_ROLE,
        emailVerified: false,
      },
    });
  }

  return requireVerification(email, ip);
}

/** Updates the signed-in mobile user's password. */
export async function PATCH(request: Request) {
  const user = await getBearerUser(request);
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });

  let body: { currentPassword?: string; newPassword?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const row = await db.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!row) return NextResponse.json({ error: 'Account not found.' }, { status: 404 });

  if (row.passwordHash) {
    if (!body.currentPassword || !(await verifyPassword(body.currentPassword, row.passwordHash))) {
      return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 400 });
    }
  }

  const newPw = String(body.newPassword ?? '');
  const weak = validatePasswordStrength(newPw, newPw);
  if (weak) return NextResponse.json({ error: weak }, { status: 400 });

  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(newPw) },
  });

  return NextResponse.json({ ok: true });
}
