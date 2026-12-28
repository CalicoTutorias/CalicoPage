/** Text key of what /api/auth/login answered (or of what the request threw). */
export function loginErrorKey(error) {
  const code = error?.code || error?.error || error?.message || '';
  if (code.includes('INVALID_CREDENTIALS') || code.includes('INVALID_LOGIN_CREDENTIALS')) return 'auth.login.errors.wrongPassword';
  if (code.includes('EMAIL_NOT_FOUND') || code.includes('USER_NOT_FOUND')) return 'auth.login.errors.userNotFound';
  if (code.includes('TOO_MANY_ATTEMPTS')) return 'auth.login.errors.tooManyAttempts';
  if (code.includes('EMAIL_NOT_VERIFIED')) return 'auth.login.errors.emailNotVerified';
  if (code.includes('ACCOUNT_DISABLED')) return 'auth.login.errors.accountDisabled';
  return 'auth.login.errors.generic';
}

/** Same for GoogleSignInButton, whose `onError` gives a code or an untranslated message. */
export function googleErrorKey(message) {
  return String(message).includes('ACCOUNT_DISABLED') ? 'auth.login.errors.accountDisabled' : 'auth.login.errors.googleFailed';
}
