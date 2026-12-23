import type { NextFunction, Request, RequestHandler, Response, Router } from "express";

type RouterMethod = "get" | "post" | "put" | "patch" | "delete" | "all";

/**
 * Wraps route handlers registered on an Express 4 Router so rejected promises
 * cleanly forward to Express's error middleware instead of triggering an
 * unhandledRejection process crash.
 */
export function wrapAsyncRouter(router: Router): Router {
  const methods: RouterMethod[] = ["get", "post", "put", "patch", "delete", "all"];
  const target = router as unknown as Record<
    RouterMethod,
    (path: unknown, ...handlers: unknown[]) => Router
  >;

  for (const method of methods) {
    const original = target[method].bind(router);
    target[method] = (routePath: unknown, ...handlers: unknown[]) => {
      const wrappedHandlers = handlers.map((handler) => {
        if (typeof handler !== "function" || handler.length === 4) {
          return handler;
        }
        const fn = handler as RequestHandler;
        return (req: Request, res: Response, next: NextFunction) => {
          Promise.resolve(fn(req, res, next)).catch(next);
        };
      });
      return original(routePath, ...wrappedHandlers);
    };
  }

  return router;
}
