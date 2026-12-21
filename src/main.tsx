import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { checkSignIn } from "./lib/google/auth";
import "./styles.css";
import "./fixes.css";
import "./tour.css";
import { applyTheme, initialTheme } from "./components/ThemeToggle";

applyTheme(initialTheme());

if (import.meta.env.DEV) void import("./dev");
void checkSignIn();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
