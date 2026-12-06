import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Admin } from "./admin";
import { Storefront } from "./storefront";
import "./style.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{location.pathname.startsWith("/admin") ? <Admin /> : <Storefront />}</StrictMode>,
);
