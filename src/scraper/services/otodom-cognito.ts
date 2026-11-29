import type { Cookie } from "puppeteer";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const DEFAULT_COGNITO_REGION = "eu-west-1";
const DEFAULT_COGNITO_CLIENT_ID = "7qfnltd713ntok0m0ohv2bn29j";

export interface RefreshedTokens {
  accessToken: string;
  idToken: string;
  expiresIn: number;
  refreshToken?: string;
}

export async function refreshCognitoTokens(
  refreshToken: string,
): Promise<RefreshedTokens | null> {
  const region = process.env.OTODOM_COGNITO_REGION ?? DEFAULT_COGNITO_REGION;
  const clientId =
    process.env.OTODOM_COGNITO_CLIENT_ID ?? DEFAULT_COGNITO_CLIENT_ID;
  const endpoint = `https://cognito-idp.${region}.amazonaws.com/`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
        "user-agent": USER_AGENT,
      },
      body: JSON.stringify({
        AuthFlow: "REFRESH_TOKEN_AUTH",
        ClientId: clientId,
        AuthParameters: { REFRESH_TOKEN: refreshToken },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as {
      AuthenticationResult?: {
        AccessToken?: string;
        IdToken?: string;
        ExpiresIn?: number;
        RefreshToken?: string;
      };
    };
    const result = payload.AuthenticationResult;
    if (result?.AccessToken === undefined || result.IdToken === undefined) {
      return null;
    }

    return {
      accessToken: result.AccessToken,
      idToken: result.IdToken,
      expiresIn: result.ExpiresIn ?? 900,
      ...(result.RefreshToken === undefined
        ? {}
        : { refreshToken: result.RefreshToken }),
    };
  } catch {
    return null;
  }
}

export function buildCookieHeaderWithTokens(
  cookies: Cookie[],
  refreshed: { accessToken: string; idToken: string } | null,
  refreshToken?: string,
): string {
  const hasRefreshInput = refreshToken !== undefined && refreshToken !== "";
  const parts: string[] = [];
  let hasAccess = false;
  let hasId = false;
  let hasRefresh = false;
  let hasLogged = false;

  for (const cookie of cookies) {
    if (cookie.name === "access_token") {
      parts.push(`access_token=${refreshed?.accessToken ?? cookie.value}`);
      hasAccess = true;
      continue;
    }
    if (cookie.name === "id_token") {
      parts.push(`id_token=${refreshed?.idToken ?? cookie.value}`);
      hasId = true;
      continue;
    }
    if (hasRefreshInput && cookie.name === "refresh_token") {
      parts.push(`refresh_token=${refreshToken}`);
      hasRefresh = true;
      continue;
    }
    if (cookie.name === "isLogged") {
      hasLogged = true;
    }
    parts.push(`${cookie.name}=${cookie.value}`);
  }

  if (refreshed !== null && !hasAccess) {
    parts.push(`access_token=${refreshed.accessToken}`);
  }
  if (refreshed !== null && !hasId) {
    parts.push(`id_token=${refreshed.idToken}`);
  }
  if (hasRefreshInput && !hasRefresh) {
    parts.push(`refresh_token=${refreshToken}`);
  }
  if ((refreshed !== null || hasRefreshInput) && !hasLogged) {
    parts.push("isLogged=1");
  }

  return parts.join("; ");
}
