import { OAuth2Client } from "google-auth-library";

export interface VerifiedGoogleProfile {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
  emailVerified: boolean;
}

export class GoogleAuthError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 401, code = "GOOGLE_AUTH_FAILED") {
    super(message);
    this.name = "GoogleAuthError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export type GoogleTokenVerifierFn = (
  idToken: string
) => Promise<VerifiedGoogleProfile>;

let customTestVerifier: GoogleTokenVerifierFn | null = null;

/**
 * Allows automated tests to inject an isolated Google ID token verifier without network calls.
 */
export function setTestGoogleTokenVerifier(
  verifier: GoogleTokenVerifierFn | null
): void {
  customTestVerifier = verifier;
}

const oauthClientCache = new Map<string, OAuth2Client>();

function getOAuthClient(clientId: string): OAuth2Client {
  let client = oauthClientCache.get(clientId);
  if (!client) {
    client = new OAuth2Client(clientId);
    oauthClientCache.set(clientId, client);
  }
  return client;
}

/**
 * Verifies a Google OAuth 2.0 ID token securely on the backend against Google's public keys
 * and configured GOOGLE_CLIENT_ID audience.
 */
export async function verifyGoogleIdToken(
  idToken: string
): Promise<VerifiedGoogleProfile> {
  if (customTestVerifier) {
    return customTestVerifier(idToken);
  }

  const clientId = (
    process.env.GOOGLE_CLIENT_ID ||
    process.env.VITE_GOOGLE_CLIENT_ID ||
    ""
  ).trim();

  if (!clientId) {
    throw new GoogleAuthError(
      "Google Sign-In is not configured on the backend (missing GOOGLE_CLIENT_ID).",
      503,
      "GOOGLE_NOT_CONFIGURED"
    );
  }

  try {
    const client = getOAuthClient(clientId);
    const ticket = await client.verifyIdToken({
      idToken,
      audience: clientId,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email) {
      throw new GoogleAuthError(
        "Google token did not include a valid user identity or email.",
        401,
        "INVALID_GOOGLE_PAYLOAD"
      );
    }
    if (!payload.email_verified) {
      throw new GoogleAuthError(
        "Your Google email address must be verified before signing in.",
        403,
        "GOOGLE_EMAIL_UNVERIFIED"
      );
    }

    const email = payload.email.trim().toLowerCase();
    const fallbackName = email.split("@")[0] || "Campteen Student";

    return {
      sub: payload.sub,
      email,
      name: (payload.name || fallbackName).trim().slice(0, 160),
      picture: payload.picture ? payload.picture.slice(0, 500) : null,
      emailVerified: true,
    };
  } catch (err) {
    if (err instanceof GoogleAuthError) throw err;
    throw new GoogleAuthError(
      "Invalid or expired Google sign-in token. Please try again.",
      401,
      "INVALID_GOOGLE_TOKEN"
    );
  }
}
