import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

describe("App routing", () => {
  const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

  const requiredRoutes = [
    "/",
    "/discovery",
    "/results",
    "/ranked",
    "/posts",
    "/history",
    "/sources",
    "/exports",
    "/settings",
  ];

  requiredRoutes.forEach((path) => {
    it(`matches a page for route "${path}" instead of falling back to root/not-found`, () => {
      const matches = router.matchRoutes(path);
      expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
    });
  });
});
