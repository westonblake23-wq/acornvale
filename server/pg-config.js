import { postgresSsl } from "./accounts.js";

/** Boot queries give up instead of holding the port closed. */
export const BOOT_DB_TIMEOUT_MS = 10_000;

/**
 * Hostname only. User, password, and database name stay out of the log.
 * A URL we cannot parse becomes a fixed label, never the raw string.
 */
export function redactedDbHost(connectionString) {
  try {
    const url = new URL(connectionString);
    return url.port ? `${url.hostname}:${url.port}` : url.hostname;
  } catch {
    return "[unparsed-host]";
  }
}

export function logDbUsing(connectionString, log = console.log) {
  log(`[db] using ${redactedDbHost(connectionString)}`);
}

export function isDbTimeout(error) {
  const message = String(error?.message || error).toLowerCase();
  return message.includes("timeout") || error?.code === "ETIMEDOUT" || error?.code === "ECONNABORTED";
}

function briefError(error) {
  return String(error?.message || error)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-url]")
    .replace(/[^\s]*password[^\s]*/gi, "[redacted]")
    .slice(0, 180);
}

export function logDbTimeout(error, connectionString, timeoutMs, log = console.error) {
  log(`[db] timeout: ${redactedDbHost(connectionString)} after ${timeoutMs}ms (${briefError(error)})`);
}

/**
 * Drop URL parameters that node-pg would turn into session startup packets
 * or into a verify-full TLS check. Neon's transaction pooler does not answer
 * unknown startup parameters (statement_timeout, channel_binding), and pg 8
 * overwrites an explicit ssl option when the URL says sslmode=require.
 * Timeouts are client-side: connectionTimeoutMillis and query_timeout.
 */
export function connectionStringForPool(connectionString) {
  try {
    const url = new URL(connectionString);
    for (const key of ["sslmode", "channel_binding", "uselibpqcompat"]) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return String(connectionString)
      .replace(/([?&])(?:sslmode|channel_binding|uselibpqcompat)=[^&]*/gi, "$1")
      .replace(/[?&]+$/, "")
      .replace(/\?&/, "?");
  }
}

export function pgPoolConfig(connectionString, { max = 3, timeoutMs = BOOT_DB_TIMEOUT_MS } = {}) {
  return {
    connectionString: connectionStringForPool(connectionString),
    ssl: postgresSsl(connectionString),
    max,
    connectionTimeoutMillis: timeoutMs,
    query_timeout: timeoutMs,
  };
}

export async function openPool(connectionString, { max = 3, timeoutMs = BOOT_DB_TIMEOUT_MS, log = console.log } = {}) {
  const pg = await import("pg");
  const Pool = pg.default?.Pool ?? pg.Pool;
  logDbUsing(connectionString, log);
  const pool = new Pool(pgPoolConfig(connectionString, { max, timeoutMs }));
  async function query(sql, params) {
    try {
      return await pool.query(sql, params);
    } catch (error) {
      if (isDbTimeout(error)) logDbTimeout(error, connectionString, timeoutMs);
      throw error;
    }
  }
  return { pool, query, timeoutMs };
}
