import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { Course } from "@/components/course/course";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <Course />
    </StrictMode>,
  );
}
