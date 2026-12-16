import { randomBytes } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import https from "node:https";
import type { TydomClientOptions } from "../client";
import { assert } from "./assert";
import { chalkKeyword, chalkString } from "./chalk";
import { debug } from "./debug";
import type { DigestAccessAuthenticationFields, MessageType } from "./http";

export type TydomResponse = Record<string, unknown> | Record<string, unknown>[];

export type CastTydomMessageProps = {
  body: string;
  headers: Map<string, string>;
  method: string | null;
  status: number | null;
  type: MessageType;
  uri: string;
  date: Date;
};

export type TydomHttpMessage = Omit<CastTydomMessageProps, "body"> & {
  body: TydomResponse;
};

export type TydomBinaryMessage = {
  type: MessageType;
  data: Buffer;
};

export const castTydomMessage = async ({
  body,
  headers,
  method,
  status,
  type,
  uri,
  date,
}: CastTydomMessageProps): Promise<TydomHttpMessage> => {
  const hasBody = body.length > 0;
  const contentType = headers.get("content-type");
  const shouldBeJson = contentType?.includes("application/json") ?? false;
  const isActuallyHtml = hasBody && body.startsWith("<!doctype html>");
  const isError = shouldBeJson && isActuallyHtml;
  const actualStatus = status === 200 && isError ? 400 : status;
  // eslint-disable-next-line @typescript-eslint/require-await
  const json = async (): Promise<TydomResponse> => {
    if (!hasBody || !shouldBeJson) {
      return {};
    }
    if (isActuallyHtml) {
      return { error: 1, body };
    }
    return JSON.parse(body) as TydomResponse;
  };
  return { type, uri, method, status: actualStatus, body: await json(), headers, date };
};

export type Client = {
  login: () => Promise<DigestAccessAuthenticationFields>;
};

/**
 * Parses a `WWW-Authenticate: Digest ...` challenge by field name, so neither
 * the order of the fields nor extra whitespace between them matters.
 */
export const parseDigestChallenge = (header: string): Record<string, string> => {
  const fields: Record<string, string> = {};
  for (const [, key, quoted, bare] of header
    .replace(/^\s*Digest\s+/i, "")
    .matchAll(/(\w+)\s*=\s*(?:"([^"]*)"|([^,\s]+))/g)) {
    if (key) {
      fields[key.toLowerCase()] = quoted ?? bare ?? "";
    }
  }
  return fields;
};

/**
 * Sends the unauthenticated request that gets the gateway's digest challenge.
 *
 * It goes out as a WebSocket upgrade, like the real connection that follows:
 * since the late-2026 firmware (SDK 03.27.x) a local gateway sends nothing back
 * to a plain HTTPS request, and only answers the upgrade with a 401. `fetch`
 * refuses to send `Connection: Upgrade`, hence `node:https`.
 */
const requestChallenge = (
  url: string,
  { userAgent, timeout }: { userAgent: string; timeout: number },
): Promise<{ status: number; authHeader: string | undefined }> =>
  new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: "GET",
      headers: {
        "User-Agent": userAgent,
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
        "Sec-WebSocket-Version": "13",
      },
    });
    // One deadline for the whole exchange (connect, TLS, answer): a gateway
    // that does not like the request just stays silent.
    const timer = setTimeout(() => {
      req.destroy(new Error(`No answer from ${new URL(url).host} after ${timeout}ms`));
    }, timeout);
    const settle = (status: number, headers: IncomingHttpHeaders) => {
      clearTimeout(timer);
      const authHeader = headers["www-authenticate"];
      resolve({ status, authHeader: Array.isArray(authHeader) ? authHeader[0] : authHeader });
    };
    req.on("response", (res) => {
      settle(res.statusCode ?? 0, res.headers);
      res.resume();
    });
    // A gateway accepting the upgrade without credentials: not a challenge,
    // but report it as a status rather than leaving the promise hanging.
    req.on("upgrade", (res, socket) => {
      settle(res.statusCode ?? 101, res.headers);
      socket.destroy();
    });
    req.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.end();
  });

export const setupClient = (config: Required<TydomClientOptions>): Client => {
  const { hostname, username, userAgent, requestTimeout } = config;

  const login = async (): Promise<DigestAccessAuthenticationFields> => {
    const searchParams = new URLSearchParams({ mac: username, appli: "1" }).toString();
    const uri = "mediation/client";
    const url = `https://${hostname}/${uri}?${searchParams}`;
    debug(`About to ${chalkKeyword("GET")} request with url=${chalkString(url)}`);
    const { status, authHeader } = await requestChallenge(url, {
      userAgent,
      timeout: Math.max(requestTimeout, 10 * 1000),
    });
    assert(status === 401, `Unexpected statusCode=${status}`);
    assert(authHeader, 'Missing required "www-authenticate" header');
    const { realm, nonce, qop, opaque } = parseDigestChallenge(authHeader);
    assert(realm, `Missing "realm" in digest challenge=${authHeader}`);
    assert(nonce, `Missing "nonce" in digest challenge=${authHeader}`);
    return {
      uri: `/${uri}?${searchParams}`,
      realm,
      nonce,
      qop: qop ?? "auth",
      ...(opaque !== undefined ? { opaque } : {}),
    };
  };

  return { login };
};
