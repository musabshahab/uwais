import { env } from "cloudflare:workers";
import { createLocalJWKSet, exportSPKI, generateKeyPair, importJWK, SignJWT, UnsecuredJWT } from "jose";
import { beforeEach, expect, test, vi } from "vitest";
import { signedIn } from "../../src/worker/access.ts";
import { OFFICE, ORIGIN, PUBLIC_KEY, token } from "./visitor.ts";

const TEAM = env.ACCESS_TEAM_DOMAIN, AUDIENCE = env.ACCESS_AUD;
const keys = createLocalJWKSet({ keys: [PUBLIC_KEY] });
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const check = (assertion: string | null, team: string = TEAM, audience: string = AUDIENCE): Promise<string | null> =>
  signedIn(new Request(ORIGIN + "/admin", { headers: assertion === null ? {} : { "cf-access-jwt-assertion": assertion } }), team, audience, keys);

// Every refusal is logged, which is noise here.
beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => undefined));

test("a good token gives the person's email", async () => {
  expect(await check(await token({ email: OFFICE }))).toBe(OFFICE);
  expect(await check(await token({ email: OFFICE, audience: ["another-app", AUDIENCE] }))).toBe(OFFICE);
});

test("the settings this site is deployed with are filled in", () => {
  expect(TEAM).toMatch(/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/);
  expect(AUDIENCE).toMatch(/^[0-9a-f]{64}$/);
});

test.each<[string, () => string | null | Promise<string>]>([
  ["no token", () => null],
  ["an empty token", () => ""],
  ["something that isn't a token", () => "let.me.in"],
  ["a token for another application", () => token({ email: OFFICE, audience: "f".repeat(64) })],
  ["a token from another team", () => token({ email: OFFICE, issuer: "https://someone-else.cloudflareaccess.com" })],
  ["a token that has run out", () => token({ email: OFFICE, expires: "-1h" })],
  ["a token signed with another key", async () => token({ email: OFFICE, key: (await generateKeyPair("RS256")).privateKey })],
  ["a token without an email, as service tokens are", () => token({})],
  ["a token with an empty email", () => token({ email: "" })],
  ["a token whose email was changed after signing", async () => {
    const [head, , signature] = (await token({ email: OFFICE })).split(".");
    const [, claims] = (await token({ email: "intruder@uwais.test", key: (await generateKeyPair("RS256")).privateKey })).split(".");
    return [head, claims, signature].join(".");
  }],
  ["an unsigned token", () => new UnsecuredJWT({ email: OFFICE }).setIssuer(TEAM).setAudience(AUDIENCE).setExpirationTime("1h").encode()],
  // The public key is public. If it were accepted as a shared secret, anyone could sign with it.
  ["a token signed with the public key's text as a shared secret", async () => {
    const pem = await exportSPKI((await importJWK(PUBLIC_KEY, "RS256", { extractable: true })) as CryptoKey);
    return secretToken(encode(pem));
  }],
  ["a token signed with the public key's number as a shared secret", () => secretToken(encode(PUBLIC_KEY.n!))],
])("%s is refused", async (_, make) => {
  expect(await check(await make())).toBeNull();
});

function secretToken(secret: Uint8Array): Promise<string> {
  return new SignJWT({ email: OFFICE }).setProtectedHeader({ alg: "HS256", kid: PUBLIC_KEY.kid! })
    .setIssuer(TEAM).setAudience(AUDIENCE).setExpirationTime("1h").sign(secret);
}

test("with a setting missing nobody gets in, not even with a token that leaves the same thing out", async () => {
  expect(await check(await token({ email: OFFICE }), "", AUDIENCE)).toBeNull();
  expect(await check(await token({ email: OFFICE }), TEAM, "")).toBeNull();
  expect(await check(await token({ email: OFFICE, issuer: "" }), "", AUDIENCE)).toBeNull();
  expect(await check(await token({ email: OFFICE, audience: "" }), TEAM, "")).toBeNull();
});
