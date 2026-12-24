// What the backend hands out for a LiveKit room.

export interface LiveKitIceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface LiveKitTokenPayload {
  serverUrl: string;
  room: string;
  identity: string;
  name: string;
  token: string;
  expiresAt: string;
  iceServers?: LiveKitIceServer[];
}
