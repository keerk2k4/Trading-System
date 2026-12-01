const REQUIRED_ENV_HINT = "Set it in auth-service/.env.";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable ${name}. ${REQUIRED_ENV_HINT}`);
  }
  return value.trim();
}

export function requireIntEnv(name: string): number {
  const raw = requireEnv(name);
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Environment variable ${name} must be an integer, got: ${raw}`);
  }
  return parsed;
}

export function requireBooleanEnv(name: string): boolean {
  const raw = requireEnv(name).toLowerCase();
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  throw new Error(`Environment variable ${name} must be \"true\" or \"false\", got: ${raw}`);
}

export function optionalEnv(name: string): string | undefined {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    return undefined;
  }
  return value.trim();
}

export function requireCsvEnv(name: string): string[] {
  const entries = requireEnv(name)
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    throw new Error(`Environment variable ${name} must contain at least one value.`);
  }
  return entries;
}