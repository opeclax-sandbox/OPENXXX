export interface SupabaseUser {
  id: string;
  email?: string;
  app_metadata?: Record<string, unknown>;
}

export class SupabaseRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "SupabaseRequestError";
  }
}

/**
 * Uses only the publishable key plus the caller's access token.
 * Never accepts or stores a service_role/secret key.
 */
export class SupabaseRestClient {
  private readonly baseUrl: string;

  constructor(
    url: string,
    private readonly publishableKey: string,
    private readonly accessToken: string,
    private readonly fetcher: typeof fetch = fetch
  ) {
    this.baseUrl = url.replace(/\/+$/, "");
    if (!/^https:\/\//i.test(this.baseUrl)) throw new Error("SUPABASE_URL must use HTTPS");
    if (!publishableKey.trim()) throw new Error("SUPABASE_PUBLISHABLE_KEY is required");
    if (!accessToken.trim()) throw new Error("A viewer access token is required");
  }

  private async request<T>(path: string): Promise<T> {
    const response = await this.fetcher(`${this.baseUrl}${path}`, {
      method: "GET",
      headers: {
        apikey: this.publishableKey,
        authorization: `Bearer ${this.accessToken}`,
        accept: "application/json"
      },
      signal: AbortSignal.timeout(8_000)
    });
    if (!response.ok) {
      // Do not forward upstream response bodies: they may contain sensitive details.
      throw new SupabaseRequestError("Supabase request rejected", response.status);
    }
    return await response.json() as T;
  }

  async getUser(): Promise<SupabaseUser> {
    const user = await this.request<SupabaseUser>("/auth/v1/user");
    if (!user?.id) throw new SupabaseRequestError("Supabase did not return an authenticated user", 401);
    return user;
  }

  async select<T>(table: string, query: Record<string, string>): Promise<T[]> {
    if (!/^[a-z_][a-z0-9_]*$/i.test(table)) throw new Error("Invalid table identifier");
    const params = new URLSearchParams(query);
    const rows = await this.request<unknown>(`/rest/v1/${table}?${params.toString()}`);
    if (!Array.isArray(rows)) throw new Error("Unexpected Supabase table response");
    return rows as T[];
  }

  async rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (!/^[a-z_][a-z0-9_]*$/i.test(name)) throw new Error("Invalid Supabase RPC identifier");
    const response = await this.fetcher(`${this.baseUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: this.publishableKey,
        authorization: `Bearer ${this.accessToken}`,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8_000)
    });
    if (!response.ok) throw new SupabaseRequestError("Supabase RPC rejected", response.status);
    return await response.json() as unknown;
  }

  async upsert<T>(table: string, row: Record<string, unknown>, onConflict: string): Promise<T[]> {
    if (!/^[a-z_][a-z0-9_]*$/i.test(table) || !/^[a-z_,]+$/i.test(onConflict)) throw new Error("Invalid Supabase upsert target");
    const response = await this.fetcher(`${this.baseUrl}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
      method: "POST",
      headers: {
        apikey: this.publishableKey,
        authorization: `Bearer ${this.accessToken}`,
        "content-type": "application/json",
        prefer: "resolution=merge-duplicates,return=representation"
      },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(8_000)
    });
    if (!response.ok) throw new SupabaseRequestError("Supabase write rejected", response.status);
    const result = await response.json() as unknown;
    if (!Array.isArray(result)) throw new Error("Unexpected Supabase write response");
    return result as T[];
  }

  async insert<T>(table: string, row: Record<string, unknown>, ignoreDuplicate = false): Promise<T[]> {
    if (!/^[a-z_][a-z0-9_]*$/i.test(table)) throw new Error("Invalid table identifier");
    const response = await this.fetcher(`${this.baseUrl}/rest/v1/${table}`, {
      method: "POST",
      headers: {
        apikey: this.publishableKey,
        authorization: `Bearer ${this.accessToken}`,
        "content-type": "application/json",
        prefer: `${ignoreDuplicate ? "resolution=ignore-duplicates," : ""}return=representation`
      },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(8_000)
    });
    if (!response.ok) throw new SupabaseRequestError("Supabase insert rejected", response.status);
    const result = await response.json() as unknown;
    if (!Array.isArray(result)) throw new Error("Unexpected Supabase insert response");
    return result as T[];
  }
}
