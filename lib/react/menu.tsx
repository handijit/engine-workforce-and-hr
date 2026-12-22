import type { MenuItemId } from "@handijitcom/engine-workforce-and-hr";
import type { ReactNode } from "react";
import {
  BarChart,
  CalendarCheck,
  CalendarWeek,
  ClockHistory,
  ExclamationCircle,
  Gear,
  House,
  People,
  Table,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  /** The item's name: a term the sector may say its own way, or a plain label. */
  readonly term?: string;
  readonly label: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const MENU: Readonly<Record<MenuItemId, MenuItem>> = {
  today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
  attendance: {
    label: "Giriş çıkış",
    route: { view: "attendance" },
    matches: ["punch-import"],
    icon: <ClockHistory />,
  },
  issues: {
    label: "Düzeltmeler",
    route: { view: "issues" },
    icon: <ExclamationCircle />,
  },
  staff: {
    term: "staff.plural",
    label: "Personel",
    route: { view: "staff-list" },
    matches: ["staff"],
    icon: <People />,
  },
  schedules: {
    term: "schedule",
    label: "Çalışma düzeni",
    route: { view: "schedules" },
    matches: ["schedule"],
    icon: <CalendarWeek />,
  },
  leave: {
    term: "leave.plural",
    label: "İzinler",
    route: { view: "leaves" },
    icon: <CalendarCheck />,
  },
  timesheet: {
    label: "Puantaj",
    route: { view: "timesheet" },
    icon: <Table />,
  },
  reports: {
    label: "Raporlar",
    route: { view: "reports" },
    matches: ["report"],
    icon: <BarChart />,
  },
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };
