import "@handijitcom/engine-workforce-and-hr/styles.css";

import type { ProgramBridge } from "@handijitcom/app-kit";
import { createClient } from "@handijitcom/electron/renderer";
import { WorkforceProgram } from "@handijitcom/engine-workforce-and-hr/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { PROGRAM } from "../../program";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <WorkforceProgram
      program={PROGRAM}
      bridge={createClient() as unknown as ProgramBridge}
    />
  </StrictMode>
);
