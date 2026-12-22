import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

const keySets = new Map<string, JWTVerifyGetKey>();

function keysOf(team: string): JWTVerifyGetKey {
  let keys = keySets.get(team);
  if (!keys) keySets.set(team, (keys = createRemoteJWKSet(new URL(`${team}/cdn-cgi/access/certs`))));
  return keys;
}

/**
 * The email of the person Cloudflare Access signed in, or null.
 * Access already stands in front of /admin; checking its token here means that
 * a gap in the Access rules can never open the admin page.
 */
export async function signedIn(request: Request, team: string, audience: string, keys?: JWTVerifyGetKey): Promise<string | null> {
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !team || !audience) return null;
  try {
    const { payload } = await jwtVerify(token, keys ?? keysOf(team), { issuer: team, audience, algorithms: ["RS256"] });
    return typeof payload.email === "string" && payload.email ? payload.email : null;
  } catch (error) {
    console.warn(JSON.stringify({ event: "access_token_refused", reason: error instanceof Error ? error.message : String(error) }));
    return null;
  }
}
