import { useEffect, useState } from "react";
export function AuthenticatedPhoto({
  src,
  alt,
  token,
  className,
}: {
  src: string;
  alt: string;
  token: () => string;
  className?: string;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    setUrl("");
    setError(false);
    const local =
      src.startsWith("/api/v1/owner/vehicles/") ||
      src.startsWith("/api/v1/operator/owner-connections/");
    if (!local) {
      if (/^https:\/\//.test(src)) setUrl(src);
      else setError(true);
      return;
    }
    const controller = new AbortController();
    let objectUrl = "";
    void fetch(src, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token()}` },
    })
      .then(async (response) => {
        if (!response.ok) throw Error("Photo unavailable");
        const blob = await response.blob();
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, token]);
  return url && !error ? (
    <img
      src={url}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => setError(true)}
    />
  ) : (
    <span className={className} role="img" aria-label={alt}>
      {error ? "Photo unavailable" : "Loading photo..."}
    </span>
  );
}
