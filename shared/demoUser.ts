/**
 * ============================================================================
 * EDITABLE DUMMY / TEST USER BLOCK (EASY TO EDIT OR REMOVE)
 * ----------------------------------------------------------------------------
 * Use this block to test login immediately without registering an account.
 *
 * How to edit:   Update `displayName`, `email`, or `password` below.
 * How to disable: Set `enabled: false` (recommended before production deploy).
 * How to remove:  Delete this file and its references in:
 *                 - `server/routes/authRoutes.ts`
 *                 - `src/components/AuthScreen.tsx`
 *                 - `src/utils/offlineFallback.ts`
 * ============================================================================
 */
export const DEMO_USER = {
  enabled: true,
  displayName: 'Test User',
  email: 'test01@gmail.com',
  password: 'test123',
} as const;
