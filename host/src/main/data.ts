// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import { createWorkforceDataHost } from "@handijitcom/engine-workforce-and-hr/sqlite";

import { PROGRAM } from "../../program";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createWorkforceDataHost({ program: PROGRAM, stylesheet: __DOCUMENT_CSS__ })
);
