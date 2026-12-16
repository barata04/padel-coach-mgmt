import "./styles.css";
import "./i18n/index.ts";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { startFaro } from "./lib/telemetry.ts";
import { createAppRouter, queryClient } from "./router.tsx";

const router = createAppRouter();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("#root element missing from index.html");

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);

// After the first render: telemetry never delays the app (S4 §3.5).
void startFaro();
