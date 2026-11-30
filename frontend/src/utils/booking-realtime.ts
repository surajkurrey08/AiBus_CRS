import { io } from "socket.io-client";

export function connectBookingRealtime(token: () => string, subscribe: (listener: () => void) => () => void) {
  const socket = io({
    autoConnect: false,
    transports: ["websocket"],
    auth: (callback) => callback({ token: token() }),
  });
  const invalidate = () => document.dispatchEvent(new Event("booking.data.changed"));
  socket.on("booking.data.changed", invalidate);
  socket.on("connect", invalidate);
  const unsubscribe = subscribe(() => {
    socket.disconnect();
    if (token()) socket.connect();
  });
  if (token()) socket.connect();
  return () => {
    unsubscribe();
    socket.disconnect();
  };
}
