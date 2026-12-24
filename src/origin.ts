import { HyperError } from "@hyper/core";

export interface Origins {
  /** The public origin of short links for this request, such as `https://go.example.com`. */
  of(req: Request): string;
  /** Whether a destination is on this app, which would redirect in circles. */
  isLoop(req: Request, destination: string): boolean;
  /** Throws when a destination is on this app. */
  rejectLoop(req: Request, destination: string): void;
}

export function publicOrigins(publicUrl: string | undefined): Origins {
  const fixed = publicUrl === undefined ? undefined : new URL(publicUrl).origin;
  const requested = (req: Request): string => {
    const url = new URL(req.url);
    // The gateway ends TLS, so the app sees plain HTTP and reads the scheme from this header.
    const scheme = req.headers.get("x-forwarded-proto") === "https" ? "https:" : url.protocol;
    return `${scheme}//${req.headers.get("host") ?? url.host}`;
  };
  const of = (req: Request): string => fixed ?? requested(req);
  const isLoop = (req: Request, destination: string): boolean => {
    const { host } = new URL(destination);
    return [of(req), requested(req)].some((origin) => new URL(origin).host === host);
  };
  return {
    of,
    isLoop,
    rejectLoop(req, destination) {
      if (!isLoop(req, destination)) return;
      throw new HyperError({
        status: 400,
        code: "redirect_loop",
        message: "Destination not allowed.",
        why: "A short link cannot point back at this site.",
      });
    },
  };
}
