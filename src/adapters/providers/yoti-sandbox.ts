export type YotiSandboxOutcome = "COMPLETE" | "FAIL";
export type YotiSandboxMethod = "AGE_ESTIMATION" | "DOC_SCAN" | "DIGITAL_ID";

export interface YotiSandboxMockConfig {
  sdkId: string;
  sessionId: string;
  apiToken?: string;
  getAccessToken?: () => Promise<string>;
}

export async function configureYotiSandboxResponse(
  config: YotiSandboxMockConfig,
  outcome: YotiSandboxOutcome,
  age: number,
  method: YotiSandboxMethod = "AGE_ESTIMATION",
  fetcher: typeof fetch = fetch
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{14,40}$/.test(config.sdkId) ||
      !/^[0-9a-f-]{36}$/i.test(config.sessionId) ||
      (!config.apiToken && !config.getAccessToken) ||
      !Number.isInteger(age) || age < 0 || age > 120 ||
      (outcome !== "COMPLETE" && outcome !== "FAIL") ||
      !["AGE_ESTIMATION", "DOC_SCAN", "DIGITAL_ID"].includes(method)) {
    throw new Error("YOTI_SANDBOX_MOCK_CONFIGURATION_INVALID");
  }
  const accessToken = config.getAccessToken ? await config.getAccessToken() : config.apiToken!;
  const endpoint = `https://age.yoti.com/sandbox/api/v1/sessions/${config.sessionId}/response-config`;
  const response = await fetcher(endpoint, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "yoti-sdk-id": config.sdkId,
      "content-type": "application/json"
    },
    body: JSON.stringify({ status: outcome, age, method }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error("YOTI_SANDBOX_RESPONSE_CONFIG_FAILED");
}
