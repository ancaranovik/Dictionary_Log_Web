import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/fonts";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/motion.css";
import "./styles/boot.css";
import "./styles/pages.css";
import "./styles/play.css";
import "./styles/flashcards.css";
import "./styles/account.css";
import "./styles/summary.css";
import "./styles/progress.css";
import "./styles/app.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
