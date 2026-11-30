/** The rules a new password must meet. Shared by the screens (to show the problem at once) and the API (which is what enforces them). */
export const PASSWORD_MIN_LENGTH = 5;

/** The first unmet rule's message, or null when the password satisfies all of them. */
export function passwordError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (!/[A-Z]/.test(password)) return "Password must include at least one uppercase letter.";
  if (!/[a-z]/.test(password)) return "Password must include at least one lowercase letter.";
  if (!/[0-9]/.test(password)) return "Password must include at least one number.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Password must include at least one special character.";
  return null;
}
