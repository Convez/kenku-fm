import { useEffect, useRef } from "react";
import { useSelector } from "react-redux";

import { RootState } from "../../app/store";

const RETRY_MS = 15000;
const MAX_RETRIES = 10;

/**
 * Restores Matrix and Jitsi sessions on launch, for unattended (service) use.
 *
 * - Matrix: connects with the saved settings, then rejoins the Matrix rooms
 *   that were selected as outputs when the app was last closed.
 * - Jitsi: joins the configured room again.
 *
 * Retries only cover a Matrix connection that never became ready; an explicit
 * "Disconnect" in the UI is respected.
 */
export function useAutoConnect() {
  const settings = useSelector((state: RootState) => state.settings);
  const outputs = useSelector((state: RootState) => state.output.outputs);
  const started = useRef(false);
  const ready = useRef(false);
  const retries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;

    const matrixRooms = outputs.filter((id) => id.startsWith("!"));
    const matrixEnabled = Boolean(
      settings.matrixAutoConnect &&
        settings.matrixHomeserverUrl &&
        settings.matrixAccessToken,
    );

    const connectMatrix = () => {
      window.kenku.connectMatrix({
        mode: settings.matrixMode,
        homeserverUrl: settings.matrixHomeserverUrl,
        accessToken: settings.matrixAccessToken,
        jwtServiceUrl: settings.matrixJwtServiceUrl,
        livekitUrl: settings.matrixLivekitUrl,
        livekitApiKey: settings.matrixLivekitApiKey,
        livekitApiSecret: settings.matrixLivekitApiSecret,
        livekitRoom: settings.matrixLivekitRoom,
        slotId: settings.matrixSlotId,
      });
    };

    const onMatrixReady = () => {
      ready.current = true;
      for (const roomId of matrixRooms) {
        window.kenku.joinMatrixRoom(roomId);
      }
    };

    const onMatrixDisconnected = () => {
      if (!matrixEnabled || ready.current || retries.current >= MAX_RETRIES) {
        return;
      }
      retries.current += 1;
      timer.current = setTimeout(connectMatrix, RETRY_MS);
    };

    window.kenku.on("MATRIX_READY", onMatrixReady);
    window.kenku.on("MATRIX_DISCONNECTED", onMatrixDisconnected);

    if (matrixEnabled) {
      connectMatrix();
    }

    if (settings.jitsiAutoJoin && settings.jitsiUrl) {
      window.kenku.connectJitsi({
        url: settings.jitsiUrl,
        jwt: settings.jitsiJwt || undefined,
        displayName: settings.jitsiDisplayName || "Kenku FM",
      });
    }

    return () => {
      window.kenku.removeAllListeners("MATRIX_READY");
      window.kenku.removeAllListeners("MATRIX_DISCONNECTED");
      if (timer.current) {
        clearTimeout(timer.current);
      }
    };
    // Run once, after redux-persist has rehydrated (App is inside PersistGate).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
