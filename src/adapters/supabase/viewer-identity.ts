import { SupabaseRestClient, SupabaseRequestError } from "./rest-client.js";

export class SupabaseViewerIdentityAdapter {
  constructor(
    private readonly url: string,
    private readonly publishableKey: string,
    private readonly fetcher: typeof fetch = fetch
  ) {}

  async authenticate(authorizationHeader: string | undefined): Promise<{ id: string; accessToken: string } | null> {
    const match = authorizationHeader?.match(/^Bearer\s+([^\s]+)$/i);
    if (!match) return null;
    try {
      const client = new SupabaseRestClient(this.url, this.publishableKey, match[1]!, this.fetcher);
      const user = await client.getUser();
      return { id: user.id, accessToken: match[1]! };
    } catch (error) {
      if (error instanceof SupabaseRequestError && (error.status === 401 || error.status === 403)) return null;
      throw error;
    }
  }
}
