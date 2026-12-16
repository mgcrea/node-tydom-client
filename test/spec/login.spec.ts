import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { TydomClientOptions } from "../../src/client";
import { parseDigestChallenge, setupClient } from "../../src/utils/tydom";
import { server } from "../msw-server";

const username = "001A25123456";
const hostname = "192.168.1.2";
const config = {
  username,
  password: "MyPassw0rd!",
  hostname,
  userAgent: "test-agent",
  requestTimeout: 1000,
} as Required<TydomClientOptions>;

const localChallenge =
  'Digest  realm="Protected Area",  qop="auth",  nonce="cb584e44c43ed6bd0bc2d9c7e242837d",  opaque="94619f8a70068b2591c2eed622525b0e"';

describe("parseDigestChallenge", () => {
  it("reads fields by name, whatever their order and spacing", () => {
    expect(parseDigestChallenge(localChallenge)).toEqual({
      realm: "Protected Area",
      qop: "auth",
      nonce: "cb584e44c43ed6bd0bc2d9c7e242837d",
      opaque: "94619f8a70068b2591c2eed622525b0e",
    });
    expect(parseDigestChallenge('Digest nonce="abc", qop=auth,realm="ServiceMedia"')).toEqual({
      nonce: "abc",
      qop: "auth",
      realm: "ServiceMedia",
    });
  });
});

describe("login", () => {
  it("asks for the challenge with a WebSocket upgrade and returns its fields", async () => {
    let seen: Headers | undefined;
    server.use(
      http.get(`https://${hostname}/mediation/client`, ({ request }) => {
        seen = request.headers;
        return new HttpResponse(null, {
          status: 401,
          headers: { "WWW-Authenticate": localChallenge },
        });
      }),
    );

    await expect(setupClient(config).login()).resolves.toEqual({
      uri: `/mediation/client?mac=${username}&appli=1`,
      realm: "Protected Area",
      qop: "auth",
      nonce: "cb584e44c43ed6bd0bc2d9c7e242837d",
      opaque: "94619f8a70068b2591c2eed622525b0e",
    });
    expect(seen?.get("upgrade")).toBe("websocket");
    expect(seen?.get("connection")).toMatch(/upgrade/i);
    expect(seen?.get("sec-websocket-version")).toBe("13");
    expect(seen?.get("sec-websocket-key")).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(seen?.get("user-agent")).toBe("test-agent");
  });

  it("rejects a non-401 answer", async () => {
    server.use(
      http.get(
        `https://${hostname}/mediation/client`,
        () => new HttpResponse(null, { status: 200 }),
      ),
    );
    await expect(setupClient(config).login()).rejects.toThrow(/statusCode=200/);
  });

  it("rejects a 401 without a challenge", async () => {
    server.use(
      http.get(
        `https://${hostname}/mediation/client`,
        () => new HttpResponse(null, { status: 401 }),
      ),
    );
    await expect(setupClient(config).login()).rejects.toThrow(/www-authenticate/);
  });
});
