import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import type { ProgramShortcut, SearchHit } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import {
  ALL_RECORDS,
  ATTACHMENTS_CHANNEL,
} from "@handijitcom/engine-workforce-and-hr";
import type { WorkforceProgramDefinition } from "@handijitcom/engine-workforce-and-hr";
import { useCallback, useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { EntryScreen } from "./entry-screen";
import { HELP } from "./help";
import { createDesk, DeskContext } from "./kit";
import { MENU, SETTINGS_ITEM } from "./menu";
import { AttendancePage } from "./pages/AttendancePage";
import { IssuesPage } from "./pages/IssuesPage";
import { LeavesPage } from "./pages/LeavesPage";
import { PunchImportPage } from "./pages/PunchImportPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { SchedulePage } from "./pages/SchedulePage";
import { SchedulesPage } from "./pages/SchedulesPage";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StaffListPage } from "./pages/StaffListPage";
import { StaffPage } from "./pages/StaffPage";
import { TimesheetPage } from "./pages/TimesheetPage";
import { TodayPage } from "./pages/TodayPage";
import type { Route } from "./routes";
import { TOURS } from "./tours";

/** Whoever works here and what is in use: the rest is offered in no form and no cell. */
const IN_USE = { active: true } as const;
const REF_FILTERS = {
  assignment: { staff: IN_USE },
  credential: { staff: IN_USE },
  day_override: { shift_type: IN_USE, staff: IN_USE },
  entitlement: { staff: IN_USE },
  leave: { staff: IN_USE, type: IN_USE },
  notice: { staff: IN_USE },
};

type WorkforceProgramProps = {
  readonly program: WorkforceProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
};

/** The page of what the search found (`shell.search`). */
const routeOf = ({ id, kind }: SearchHit): Route | null =>
  kind === "employee" ? { view: "staff", id: String(id) } : null;

/** The screens that are a form from the start: none opens while the program is read-only. */
const isWriteRoute = (route: Route): boolean =>
  route.view === "punch-import" ||
  route.view === "import" ||
  (route.view === "schedule" && route.id === null);

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const WorkforceProgram: FC<WorkforceProgramProps> = ({ program, bridge }) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  // An import may be taken back from its message while another screen is open: that screen is
  // then drawn again and reads what is left.
  const [imports, setImports] = useState(0);
  const items = useMemo(
    () =>
      program.menu.map((id) => {
        const { term, label, ...item } = MENU[id];
        return {
          id,
          ...item,
          label: term === undefined ? label : program.term(term),
        };
      }),
    [program]
  );
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  /** The screens that show what an import wrote read it again, taken back from wherever it is. */
  const drawAnew = useCallback(() => setImports((count) => count + 1), []);
  const [isEntering, setEntering] = useState(false);
  const enter = useCallback(() => setEntering(true), []);
  const leave = useCallback(() => setEntering(false), []);
  const desk = useMemo(
    () =>
      createDesk(
        bridge,
        program.isModuleOn("attachments")
          ? createAttachmentClient(
              (method, args) =>
                bridge.invoke(ATTACHMENTS_CHANNEL, { method, args }) as never
            )
          : null,
        enter
      ),
    [bridge, enter, program]
  );
  const shortcuts = useMemo(
    (): readonly ProgramShortcut[] => [
      {
        id: "workforce.entry",
        shortcut: "F9",
        label: "Giriş ekranı",
        group: "Program",
        run: enter,
      },
    ],
    [enter]
  );
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "today":
        return <TodayPage key={imports} />;
      case "attendance":
        return <AttendancePage key={imports} {...route} />;
      case "punch-import":
        return <PunchImportPage onUndone={drawAnew} />;
      case "issues":
        return <IssuesPage key={imports} {...route} />;
      case "staff-list":
        return <StaffListPage key={imports} {...route} />;
      case "staff":
        return <StaffPage key={`${route.id} ${String(imports)}`} {...route} />;
      case "schedules":
        return <SchedulesPage {...route} />;
      case "schedule":
        return <SchedulePage key={route.id} id={route.id} />;
      case "leaves":
        return <LeavesPage key={imports} {...route} />;
      case "timesheet":
        return <TimesheetPage key={imports} {...route} />;
      case "reports":
        return <ReportsScreen />;
      case "report":
        return <ReportDetailScreen key={route.id} id={route.id} />;
      case "import":
        return (
          <ImportPage
            onDone={(outcome) => {
              if (outcome !== "cancelled") drawAnew();
            }}
          />
        );
      case "settings":
        // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
        return (
          <SettingsScreen
            bridge={bridge}
            {...(route.section === undefined ? {} : { section: route.section })}
          />
        );
    }
  };
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder="Personel, telefon, sicil ya da kart no ara"
          kindLabels={{ employee: program.term("staff") }}
        />
      }
      help={HELP}
      tours={TOURS}
      shortcuts={shortcuts}
      newRecordKey
      isWriteRoute={isWriteRoute}
      helpScreenOf={helpScreenOf}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects="personel, vardiyalar ve okumalar"
          done={done}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={program}
          terms={program.lookup}
          records={ALL_RECORDS}
          refFilters={REF_FILTERS}
        >
          <DeskContext value={desk}>
            {screenOf(route)}
            {isEntering && <EntryScreen onClose={leave} />}
          </DeskContext>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { WorkforceProgramProps };
export { WorkforceProgram };
