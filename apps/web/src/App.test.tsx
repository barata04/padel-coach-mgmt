import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createAppRouter, queryClient } from "./router.tsx";

describe("web app", () => {
  it("renders the home route in Portuguese by default", async () => {
    const router = createAppRouter({ history: createMemoryHistory({ initialEntries: ["/"] }) });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Padel Coach Mgmt" })).toBeInTheDocument();
    expect(
      screen.getByText("Gestão de jogos, marcador ao vivo e estatísticas de padel"),
    ).toBeInTheDocument();
  });
});
