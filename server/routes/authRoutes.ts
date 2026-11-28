import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { DEMO_USER } from '../../shared/demoUser.ts';
import {
  classifyFirebaseVerificationError,
  isFirebaseAdminConfigured,
  verifyFirebaseIdToken,
} from '../../src/lib/firebase-admin.ts';
import { config } from '../config.ts';
import {
  clearSessionCookie,
  requireAuth,
  setSessionCookie,
} from '../middleware/auth.ts';
import {
  ConflictError,
  FirebaseValidationError,
  UnauthorizedError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  consumePasswordResetToken,
  createPasswordResetToken,
  createUser,
  findUserByEmail,
  findUserById,
  getOrCreateFirebaseUser,
  updateUserDisplayName,
  updateUserPassword,
} from '../repositories/userRepository.ts';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
  updateProfileSchema,
} from '../schemas/apiSchemas.ts';
import {
  hashPassword,
  hashResetToken,
  signSessionToken,
  verifyPassword,
} from '../utils/security.ts';

export const authRouter = Router();

const authRateLimiter = createRateLimiter({
  name: 'auth',
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.authMax,
  keyBy: 'ip',
});

const firebaseSessionSchema = z.object({
  idToken: z.string().min(20, 'Valid Firebase ID token is required.'),
  rememberSession: z.boolean().optional().default(true),
});

authRouter.get('/providers', (_req, res) => {
  res.json({
    googleOAuthConfigured: isFirebaseAdminConfigured(),
    aiConfigured: Boolean(config.geminiApiKey),
  });
});

authRouter.post('/firebase-session', authRateLimiter, async (req, res, next) => {
  try {
    const body = firebaseSessionSchema.parse(req.body);
    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(body.idToken);
    } catch (err) {
      throw new FirebaseValidationError(classifyFirebaseVerificationError(err));
    }

    if (!decoded.uid || !decoded.email) {
      throw new UnauthorizedError('Google account did not supply a verified email address.');
    }

    const user = await getOrCreateFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
    });

    const token = signSessionToken(user.id, user.email);
    if (body.rememberSession) {
      setSessionCookie(req, res, token);
    }

    res.json({
      token,
      user: {
        id: user.id,
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        authProvider: user.authProvider,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/signup', authRateLimiter, async (req, res, next) => {
  try {
    const body = signupSchema.parse(req.body);
    const existing = await findUserByEmail(body.email);
    if (existing) {
      throw new ConflictError('An account with this email address already exists.');
    }

    const passwordHash = hashPassword(body.password);
    const user = await createUser({
      email: body.email,
      displayName: body.displayName,
      passwordHash,
      authProvider: 'email',
    });

    const token = signSessionToken(user.id, user.email);
    setSessionCookie(req, res, token);

    res.status(201).json({
      token,
      user: {
        id: user.id,
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        authProvider: user.authProvider,
      },
    });
  } catch (err) {
    next(err);
  }
});

const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

function matchesDemoUser(email: string, password: string): boolean {
  if (!DEMO_USER.enabled) return false;
  if (config.isProduction && process.env.ALLOW_DEMO_USER !== 'true') return false;
  if (email.trim().toLowerCase() !== DEMO_USER.email.trim().toLowerCase()) return false;
  const providedDigest = crypto.createHash('sha256').update(password).digest();
  const expectedDigest = crypto.createHash('sha256').update(DEMO_USER.password).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

authRouter.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);

    // --- BEGIN EDITABLE DUMMY USER AUTH (Configured in shared/demoUser.ts) ---
    if (matchesDemoUser(body.email, body.password)) {
      let demoUser = await findUserByEmail(DEMO_USER.email);
      if (!demoUser) {
        demoUser = await createUser({
          email: DEMO_USER.email,
          displayName: DEMO_USER.displayName,
          passwordHash: hashPassword(DEMO_USER.password),
          authProvider: 'email',
        });
      }
      const token = signSessionToken(demoUser.id, demoUser.email);
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: {
          id: demoUser.id,
          uid: demoUser.uid,
          email: demoUser.email,
          displayName: demoUser.displayName,
          authProvider: demoUser.authProvider,
        },
      });
      return;
    }
    // --- END EDITABLE DUMMY USER AUTH ---

    const user = await findUserByEmail(body.email);
    const hashToCheck = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const isPasswordValid = verifyPassword(body.password, hashToCheck);
    if (!user || !user.passwordHash || !isPasswordValid) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    const token = signSessionToken(user.id, user.email);
    setSessionCookie(req, res, token);

    res.json({
      token,
      user: {
        id: user.id,
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        authProvider: user.authProvider,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ success: true });
});

authRouter.get('/session', (req, res, next) => {
  void requireAuth(req, res, (err?: unknown) => {
    if (err) {
      if (err instanceof UnauthorizedError) {
        res.json({ authenticated: false, token: null, user: null });
        return;
      }
      next(err);
      return;
    }

    const user = req.authUser;
    if (!user) {
      res.json({ authenticated: false, token: null, user: null });
      return;
    }

    const freshToken = signSessionToken(user.id, user.email);
    res.json({
      authenticated: true,
      token: freshToken,
      user,
    });
  });
});

authRouter.get('/me', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser;
    if (!user) {
      throw new UnauthorizedError('Authentication required. Please sign in.');
    }
    const freshToken = signSessionToken(user.id, user.email);
    res.json({
      token: freshToken,
      user,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const body = updateProfileSchema.parse(req.body);
    const updated = await updateUserDisplayName(req.authUser!.id, body.displayName);
    if (!updated) {
      throw new UnauthorizedError('Account not found.');
    }
    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        displayName: updated.displayName,
        authProvider: updated.authProvider,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/change-password', requireAuth, authRateLimiter, async (req, res, next) => {
  try {
    const body = changePasswordSchema.parse(req.body);
    const user = await findUserById(req.authUser!.id);
    if (!user || !user.passwordHash) {
      throw new ValidationError('Password changes are managed by Google Sign-In for this account.');
    }
    if (!verifyPassword(body.currentPassword, user.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }
    await updateUserPassword(user.id, hashPassword(body.newPassword));
    res.json({ message: 'Your password has been updated.' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    const body = forgotPasswordSchema.parse(req.body);
    const user = await findUserByEmail(body.email);

    if (user && user.authProvider === 'email') {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = hashResetToken(rawToken);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      await createPasswordResetToken(user.id, tokenHash, expiresAt);

      if (!config.isProduction) {
        console.info(
          `[ReqLens Dev] Password reset requested for ${user.email}. One-time token: ${rawToken}`,
        );
      }
    }

    res.json({
      message:
        'If an account exists for that email address, password reset instructions have been generated.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authRateLimiter, async (req, res, next) => {
  try {
    const body = resetPasswordSchema.parse(req.body);
    const tokenHash = hashResetToken(body.token);
    const consumed = await consumePasswordResetToken(tokenHash);
    if (!consumed) {
      throw new ValidationError('Reset token is invalid or has expired.');
    }

    const nextHash = hashPassword(body.newPassword);
    await updateUserPassword(consumed.userId, nextHash);

    res.json({ message: 'Your password has been updated. You may now sign in.' });
  } catch (err) {
    next(err);
  }
});
