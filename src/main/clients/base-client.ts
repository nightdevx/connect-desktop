import { net } from "electron";
import { attachPictureUrls } from "../../shared/picture-urls";
import { withScreenFeature } from "../ekran-engine/feature";
import { withVoiceFeature } from "../ses-engine/voice-engine";

export interface ErrorResponse {
  code?: string;
  error?: string;
  message?: string;
  // Set by the backend's version gate (426): this build is below the
  // operator's minimum.
  reason?: string;
  minimumVersion?: string;
  // USER_BANNED with an end: the instant, RFC 3339, for the client to show in
  // its own time zone (the message has it in Turkey's).
  bannedUntil?: string;
}

// The rate limiter answers in English ("too many requests, please slow down"),
// and the message is shown as it comes. The other 429s (the diagnostics quota)
// are already Turkish.
const TOO_MANY_REQUESTS_MESSAGE = "Çok sık istek gönderildi. Biraz bekleyip tekrar dene.";

const errorFromResponse = (
  status: number,
  payload: ErrorResponse | null,
  fallback: string,
): DesktopApiError => {
  reportIfOutdated(status, payload);
  const code = payload?.code ?? "REQUEST_FAILED";
  const message =
    code === "TOO_MANY_REQUESTS"
      ? TOO_MANY_REQUESTS_MESSAGE
      : payload?.message ?? payload?.error ?? fallback;
  return new DesktopApiError(
    code,
    status,
    message,
    typeof payload?.bannedUntil === "string" ? { bannedUntil: payload.bannedUntil } : undefined,
  );
};

// Who hears that the server turned this build away as too old. Set once at
// startup (main/index.ts) to the updater, which locks the app behind its gate
// as soon as there is a newer release to install.
let clientOutdatedHandler: ((minimumVersion: string | null) => void) | null = null;

export const setClientOutdatedHandler = (
  handler: (minimumVersion: string | null) => void,
): void => {
  clientOutdatedHandler = handler;
};

const reportIfOutdated = (status: number, payload: ErrorResponse | null): void => {
  if (status === 426 && payload?.reason === "CLIENT_OUTDATED") {
    clientOutdatedHandler?.(payload.minimumVersion ?? null);
  }
};

// Every request goes through Chromium's network stack, not Node's.
//
// Node's global fetch is undici, whose default agent drops an idle connection
// after 4 seconds. This app's control-plane calls are spaced further apart than
// that almost by definition — the roster backstop is 8s, lobby messages 30s, a
// click is whenever the user clicks — so nearly every request was paying for a
// fresh TCP connect and TLS handshake to a remote HTTPS backend.
//
// Measured against the production backend from inside Electron:
//
//   undici     cold 259ms | 9s idle 100ms | 20s idle  95ms
//   net.fetch  cold 363ms | 9s idle  39ms | 20s idle  32ms | 35s idle 38ms
//
// Chromium keeps the (HTTP/2) session alive across those gaps, so the steady
// state is one round trip instead of a handshake plus a round trip: ~60ms off
// every call the user waits on. It also brings the system proxy, the OS
// certificate store and Chromium's DNS cache along with it.
//
// no-store because these are API responses: react-query owns caching, and the
// disk cache has no business holding a roster or a message list.
// `cache` is spelled out because net.fetch honours it (Chromium's stack) while
// the RequestInit type main compiles against (Node's fetch) has no such field.
const requestInit = (init: RequestInit): RequestInit & {
  cache?: "no-store";
  bypassCustomProtocolHandlers?: boolean;
} => ({
  ...init,
  cache: "no-store",
  // The backend is plain https. Nothing here should ever be answerable by a
  // protocol handler this app registered.
  bypassCustomProtocolHandlers: true,
});

export class DesktopApiError extends Error {
  public constructor(
    public readonly code: string,
    public readonly statusCode: number,
    message: string,
    // What the backend put beside code and error that a client acts on.
    public readonly details?: { bannedUntil?: string },
  ) {
    super(message);
    this.name = "DesktopApiError";
  }
}

const DEFAULT_REQUEST_TIMEOUT_MS = 8_000;

// What this build understands beyond the original API. "guilds": it knows
// about servers, so the backend shows every server the user is in; a client
// that does not say so sees NIGHT only. "staff-view": platform staff get every
// server's rooms, to open one without joining. "turkiye": it can draw the Türkiye
// Turu board game; "turkiye2": also without a round limit and with teams.
// Sockets say it as ?features=.
// "ekran-share" is not in the fixed list: the screen engine's probe decides it
// at run time (ekran-engine/feature.ts), and so does the voice engine for
// "ses-1" (ses-engine/voice-engine.ts), so every request asks getClientFeatures().
export const FEATURES_HEADER = "X-Connect-Features";
// The fixed part, a literal: scripts/check-staff-view.cjs reads it from source.
export const CLIENT_FEATURES = "guilds,staff-view,turkiye,turkiye2";
export const getClientFeatures = (): string => withVoiceFeature(withScreenFeature(CLIENT_FEATURES));

/** "?guildId=…" for the routes scoped to one server, "" for NIGHT. */
export const guildQuery = (guildId?: string): string =>
  guildId ? `?guildId=${encodeURIComponent(guildId)}` : "";

export class BaseClient {
  public constructor(private readonly baseUrl: string) {}

  // timeoutMs is overridable because the default is sized for small
  // control-plane calls; a send carrying a 5 MB base64 attachment legitimately
  // takes longer than 8s on a slow uplink and must not be aborted as "hung".
  public async request<T>(
    path: string,
    init: RequestInit,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    return (await this.exchange<T>(path, init, timeoutMs, false)).body as T;
  }

  // request() for a conditional GET (If-None-Match): a 304 is an answer, not
  // an error, and the response headers (the ETag) are needed. Every other
  // status behaves exactly as in request().
  public async requestConditional<T>(
    path: string,
    init: RequestInit,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  ): Promise<{ status: number; etag: string | null; body: T | undefined }> {
    return this.exchange<T>(path, init, timeoutMs, true);
  }

  private async exchange<T>(
    path: string,
    init: RequestInit,
    timeoutMs: number,
    allowNotModified: boolean,
  ): Promise<{ status: number; etag: string | null; body: T | undefined }> {
    const targetUrl = `${this.baseUrl}${path}`;

    // Bound every request so a hung socket can't stall reconnect/join chains
    // indefinitely; timeout surfaces as a retryable error for the backoff logic.
    //
    // The timeout has to cover the BODY, not just the headers. fetch resolves
    // as soon as headers arrive, and clearing the timer there left
    // `await response.json()` streaming with no deadline — a captive portal or
    // a proxy that flushes headers then stalls left the IPC handler awaiting
    // forever, and the lobby reconnect guard (set before the call, cleared only
    // in .finally) stayed true for the rest of the session, so the lobby could
    // never reconnect again.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    // A caller-supplied signal used to REPLACE ours, silently disabling the
    // timeout. Honour both.
    if (init.signal) {
      if (init.signal.aborted) {
        controller.abort();
      } else {
        init.signal.addEventListener("abort", () => controller.abort(), {
          once: true,
        });
      }
    }

    try {
      const response = await net.fetch(
        targetUrl,
        requestInit({
          ...init,
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            [FEATURES_HEADER]: getClientFeatures(),
            ...(init.headers ?? {}),
          },
        }),
      );

      if (!response.ok && !(allowNotModified && response.status === 304)) {
        const payload = (await this.tryParseJson(
          response,
        )) as ErrorResponse | null;
        throw errorFromResponse(response.status, payload, "İstek başarısız oldu.");
      }

      const etag = response.headers.get("etag");

      // 204 No Content (marking a conversation read) has no body to parse;
      // response.json() threw on it and the call was logged as unreachable.
      // A 304 has none either.
      if (response.status === 204 || response.status === 304) {
        return { status: response.status, etag, body: undefined };
      }

      // A newer backend sends picture versions where the base64 used to be;
      // every response gets the addresses the page loads them from.
      return {
        status: response.status,
        etag,
        body: attachPictureUrls((await response.json()) as T),
      };
    } catch (error) {
      // A DesktopApiError from the !response.ok branch above is already the
      // shape callers expect; do not rewrap it as a transport failure.
      if (error instanceof DesktopApiError) {
        throw error;
      }

      // The message is what a person reads; the URL and the transport's
      // reason are for the log. "Backend istegi zaman asimina ugradi
      // (https://...)" on screen read like a crash, and it is a blip.
      if (controller.signal.aborted) {
        console.warn(`[backend] no answer in ${timeoutMs} ms: ${targetUrl}`);
        throw new DesktopApiError("REQUEST_TIMEOUT", 504, "Sunucu yanıt vermedi.");
      }

      const reason = error instanceof Error ? error.message : "fetch failed";
      console.warn(`[backend] unreachable: ${targetUrl}: ${reason}`);
      throw new DesktopApiError("BACKEND_UNREACHABLE", 503, "Sunucuya bağlanılamadı.");
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // requestBinary is request() for endpoints that answer bytes rather than
  // JSON (currently only chat attachment downloads).
  //
  // It gets its own, much longer deadline: the shared 8s budget is sized for
  // small control-plane calls, and a 5 MB file over a slow link legitimately
  // takes longer than that.
  public async requestBinary(
    path: string,
    init: RequestInit,
    timeoutMs = 60_000,
  ): Promise<{ mimeType: string; bytes: Buffer }> {
    const targetUrl = `${this.baseUrl}${path}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await net.fetch(
        targetUrl,
        requestInit({
          ...init,
          signal: controller.signal,
          headers: { [FEATURES_HEADER]: getClientFeatures(), ...(init.headers ?? {}) },
        }),
      );

      if (!response.ok) {
        const payload = (await this.tryParseJson(
          response,
        )) as ErrorResponse | null;
        throw errorFromResponse(response.status, payload, "Dosya indirilemedi");
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      return {
        mimeType:
          response.headers.get("content-type") ?? "application/octet-stream",
        bytes: buffer,
      };
    } catch (error) {
      if (error instanceof DesktopApiError) {
        throw error;
      }

      if (controller.signal.aborted) {
        console.warn(`[backend] download got no answer in ${timeoutMs} ms: ${targetUrl}`);
        throw new DesktopApiError("REQUEST_TIMEOUT", 504, "Dosya indirilemedi: sunucu yanıt vermedi.");
      }

      const reason = error instanceof Error ? error.message : "fetch failed";
      console.warn(`[backend] download unreachable: ${targetUrl}: ${reason}`);
      throw new DesktopApiError("BACKEND_UNREACHABLE", 503, "Sunucuya bağlanılamadı.");
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async tryParseJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }
}
