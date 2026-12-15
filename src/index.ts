import { createApp } from "./http/server.js";
import { SourceRegistry } from "./services/source-registry.js";

const registry = new SourceRegistry();
// No real media URLs or providers are registered in the public starter repository.
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 8787);
const allowlist = (process.env.PROVIDER_HOST_ALLOWLIST ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const supabaseUrl = process.env.SUPABASE_URL;
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && supabasePublishableKey
  ? { url: supabaseUrl, publishableKey: supabasePublishableKey }
  : undefined;

createApp(registry, allowlist, supabase).listen(port, host, () => {
  process.stdout.write(`OPENXXX listening on http://${host}:${port}\n`);
});
