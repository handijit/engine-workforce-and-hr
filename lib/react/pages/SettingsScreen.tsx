import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import { ALL_RECORDS, isImported } from "@handijitcom/engine-workforce-and-hr";
import type { FC } from "react";

import type { Route, SettingsSection } from "../routes";
import {
  DepartmentSettings,
  LeaveTypeSettings,
  ReaderSettings,
  ShiftSettings,
  usePrivacySettings,
  useRuleSettings,
} from "./settings-sections";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSection;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

/** Ayarlar (TASARIM section 3): app-kit's sections, the engine's own above Yedekleme. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const company = useCompanySettings();
  const rules = useRuleSettings();
  const privacy = usePrivacySettings();
  return (
    <SettingsPage<SettingsSection>
      sections={[
        { id: "company", label: "Firma", ...company },
        {
          id: "readers",
          label: "Okuma yöntemleri ve okuyucular",
          description:
            "Terminalin dosyasını siz alırsınız ya da program klasörü izler; giriş ekranı bu bilgisayardır.",
          content: <ReaderSettings />,
        },
        {
          id: "shifts",
          label: "Vardiya türleri",
          description: "Çalışma saatleri, mola ve toleranslar.",
          content: <ShiftSettings />,
        },
        {
          id: "leave-types",
          label: "İzin türleri ve puantaj kodları",
          description: "Puantajda izin gününe yazılan harf buradan gelir.",
          content: <LeaveTypeSettings />,
        },
        {
          id: "departments",
          label: "Departmanlar",
          content: <DepartmentSettings />,
        },
        { id: "rules", label: "Puantaj kuralları", ...rules },
        {
          id: "privacy",
          label: "KVKK",
          description:
            "Aydınlatma kayıtları, okumaları saklama süresi ve imha.",
          ...privacy,
        },
        {
          id: "import",
          label: HAS_IMPORT ? "İçe ve dışa aktarma" : "Dışa aktarma",
          content: (
            <>
              {HAS_IMPORT && (
                <ImportSettings
                  onStart={() => navigation.navigate({ view: "import" })}
                />
              )}
              <ExportSettings />
            </>
          ),
        },
        { id: "sample", label: "Örnek veri", content: <SampleSettings /> },
        {
          id: "backup",
          label: "Yedekleme",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: LICENSE_SECTION,
          label: "Lisans",
          content: <LicenseSettingsSection />,
        },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
