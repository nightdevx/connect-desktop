// The app's own sound on its way to the voice engine while the user is in a
// voice room (services/page-sound.ts in the page, ses-engine/page-sound.ts in
// main). The page asks for a port, main opens one connection to the engine's
// sound pipe for it and answers with the port. From then on the port carries
// Float32Arrays, interleaved 48 kHz stereo, and closing it on either side ends
// the sound. An answer without a port: the engine does not take it.

/** Page to main: (id, whether the page wants to capture its own sound). Main to page: (id) with the port. */
export const SOUND_PORT_CHANNEL = "desktop:sound-port";
/** The preload hands the answer on with window.postMessage: { type, id } and the port. */
export const SOUND_PORT_MESSAGE_TYPE = "connect:sound-port";

export const SOUND_SAMPLE_RATE = 48_000;
