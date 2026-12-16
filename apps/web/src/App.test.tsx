import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "./locales/en/common.json";
import pt from "./locales/pt/common.json";
import { createAppRouter, queryClient } from "./router.tsx";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe("web app", () => {
  it("renders Home in Portuguese by default, with the tabs (S3c D3)", async () => {
    const router = createAppRouter({ history: createMemoryHistory({ initialEntries: ["/"] }) });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Painel" })).toBeInTheDocument();
    expect((await screen.findAllByRole("link", { name: /Novo jogo/ })).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Jogos" }).length).toBeGreaterThan(0);
  });

  it("has the same translation keys in PT and EN (S2 §5.6)", () => {
    expect(keys(en).sort()).toEqual(keys(pt).sort());
  });
});
