export type PrinterAccess = { username: string; password: string; version: string };
export type PrinterInput = { username: string; password: string; version: string | null };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function printerInput(value: unknown): PrinterInput | null {
  if (!value || typeof value !== 'object') return null;
  const { username, password, version } = value as Record<string, unknown>;
  if (typeof username !== 'string' || !username.trim() || username.trim().length > 200
    || typeof password !== 'string' || !password.trim() || password.length > 512
    || /[\u0000-\u001f\u007f]/.test(username + password)
    || (version !== null && (typeof version !== 'string' || !uuid.test(version)))) return null;
  // Do not trim passwords: leading/trailing spaces may be part of the credential.
  return { username: username.trim(), password, version };
}

export function printerAccess(value: unknown): PrinterAccess | null {
  const result = printerInput(value);
  return result?.version ? result as PrinterAccess : null;
}
